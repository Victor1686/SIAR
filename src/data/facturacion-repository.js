
// Listar facturas
async function listarFacturas(conexion) {
    const [facturas] = await conexion.execute(`
        SELECT
            f.id_factura,
            f.id_pedido,
            f.id_usuario,
            f.numero,
            f.fecha_hora,
            f.subtotal,
            f.descuento,
            f.impuesto,
            f.total,
            f.estado,
            u.nombre AS usuario,
            m.numero AS mesa,
            COALESCE(pagos.total_pagado, 0) AS total_pagado
        FROM factura f
        INNER JOIN usuario u ON f.id_usuario = u.id_usuario
        INNER JOIN pedido pe ON f.id_pedido = pe.id_pedido
        INNER JOIN mesa m ON pe.id_mesa = m.id_mesa
        LEFT JOIN (
            SELECT
                id_factura,
                SUM(monto) AS total_pagado
            FROM pago
            GROUP BY id_factura
        ) pagos ON pagos.id_factura = f.id_factura
        ORDER BY f.fecha_hora DESC
    `);

    return facturas;
}

// Obtener una factura
async function obtenerFactura(conexion, idFactura) {
    const [facturas] = await conexion.execute(`
        SELECT
            f.*,
            u.nombre AS usuario,
            pe.id_mesa,
            m.numero AS mesa
        FROM factura f
        INNER JOIN usuario u ON f.id_usuario = u.id_usuario
        INNER JOIN pedido pe ON f.id_pedido = pe.id_pedido
        INNER JOIN mesa m ON pe.id_mesa = m.id_mesa
        WHERE f.id_factura = ?
    `, [idFactura]);

    return facturas[0] || null;
}

// Obtener pedidos entregados que todavía no tienen factura
async function listarPedidosPendientesFacturar(conexion) {
    const [pedidos] = await conexion.execute(`
        SELECT
            p.id_pedido,
            p.id_mesa,
            m.numero AS mesa,
            p.fecha_hora,
            p.total
        FROM pedido p
        INNER JOIN mesa m ON p.id_mesa = m.id_mesa
        LEFT JOIN factura f ON p.id_pedido = f.id_pedido
        WHERE p.estado = 'Entregado'
        AND f.id_factura IS NULL
        ORDER BY p.fecha_hora DESC
    `);

    return pedidos;
}

// Obtener un pedido para generar su factura
async function obtenerPedidoParaFacturar(conexion, idPedido) {
    const [pedidos] = await conexion.execute(`
        SELECT id_pedido, id_mesa, id_usuario, estado, total
        FROM pedido
        WHERE id_pedido = ?
        FOR UPDATE
    `, [idPedido]);

    return pedidos[0] || null;
}

// Obtener detalles del pedido
async function obtenerDetallesPedido(conexion, idPedido) {
    const [detalles] = await conexion.execute(`
        SELECT
            d.id_detalle,
            d.id_producto,
            pr.nombre AS producto,
            d.cantidad,
            d.precio_unitario,
            (d.cantidad * d.precio_unitario) AS subtotal
        FROM detalle_pedido d
        INNER JOIN producto pr ON d.id_producto = pr.id_producto
        WHERE d.id_pedido = ?
        ORDER BY d.id_detalle
    `, [idPedido]);

    return detalles;
}

// Crear factura
async function crearFactura(conexion, datos) {
    const [resultado] = await conexion.execute(`
        INSERT INTO factura
            (id_pedido, id_usuario, numero, subtotal, descuento, impuesto, total)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
        datos.id_pedido,
        datos.id_usuario,
        datos.numero,
        datos.subtotal,
        datos.descuento,
        datos.impuesto,
        datos.total
    ]);

    return resultado.insertId;
}

// Registrar pago
async function registrarPago(conexion, datos) {
    const [resultado] = await conexion.execute(`
        INSERT INTO pago (id_factura, metodo, monto)
        VALUES (?, ?, ?)
    `, [
        datos.id_factura,
        datos.metodo,
        datos.monto
    ]);

    return resultado.insertId;
}

// Consultar pagos de una factura
async function listarPagos(conexion, idFactura) {
    const [pagos] = await conexion.execute(`
        SELECT id_pago, metodo, monto
        FROM pago
        WHERE id_factura = ?
        ORDER BY id_pago DESC
    `, [idFactura]);

    return pagos;
}

// Actualizar estado de factura
async function actualizarEstadoFactura(conexion, idFactura, estado) {
    await conexion.execute(`
        UPDATE factura
        SET estado = ?
        WHERE id_factura = ?
    `, [estado, idFactura]);
}

// Actualizar estado del pedido
async function actualizarEstadoPedido(conexion, idPedido, estado) {
    await conexion.execute(`
        UPDATE pedido
        SET estado = ?
        WHERE id_pedido = ?
    `, [estado, idPedido]);
}

module.exports = {
    listarFacturas,
    obtenerFactura,
    listarPedidosPendientesFacturar,
    obtenerPedidoParaFacturar,
    obtenerDetallesPedido,
    crearFactura,
    registrarPago,
    listarPagos,
    actualizarEstadoFactura,
    actualizarEstadoPedido
};
