
const facturacionRepository = require("../data/facturacion-repository");
const pedidosRepository = require("../data/pedidos-repository");

// Validar identificadores
function validarId(id) {
    return Number.isInteger(Number(id)) && Number(id) > 0;
}

// Redondear valores monetarios
function redondear(valor) {
    return Math.round((valor + Number.EPSILON) * 100) / 100;
}

// Validar usuario activo
async function validarUsuario(conexion, idUsuario) {
    if (!validarId(idUsuario)) {
        throw new Error("USUARIO_INVALIDO");
    }

    const [usuarios] = await conexion.execute(
        `SELECT id_usuario
         FROM usuario
         WHERE id_usuario = ? AND activo = 1`,
        [idUsuario]
    );

    if (!usuarios.length) {
        throw new Error("USUARIO_NO_EXISTE");
    }
}

// Listar facturas
async function listarFacturas(conexion) {
    return await facturacionRepository.listarFacturas(conexion);
}

// Consultar una factura
async function obtenerFactura(conexion, idFactura) {
    if (!validarId(idFactura)) {
        throw new Error("ID_INVALIDO");
    }

    const factura = await facturacionRepository.obtenerFactura(
        conexion,
        idFactura
    );

    if (!factura) {
        throw new Error("FACTURA_NO_EXISTE");
    }

    const pagos = await facturacionRepository.listarPagos(
        conexion,
        idFactura
    );

    return { ...factura, pagos };
}

// Listar pedidos disponibles para facturar
async function listarPedidosPendientesFacturar(conexion) {
    return await facturacionRepository.listarPedidosPendientesFacturar(
        conexion
    );
}

// Generar factura
async function generarFactura(conexion, idPedido, idUsuario) {
    if (!validarId(idPedido)) {
        throw new Error("ID_INVALIDO");
    }

    const connection = await conexion.getConnection();

    try {
        await connection.beginTransaction();

        await validarUsuario(connection, idUsuario);

        const pedido = await facturacionRepository.obtenerPedidoParaFacturar(
            connection,
            idPedido
        );

        if (!pedido) {
            throw new Error("PEDIDO_NO_EXISTE");
        }

        if (pedido.estado !== "Entregado") {
            throw new Error("PEDIDO_NO_ENTREGADO");
        }

        const [facturasExistentes] = await connection.execute(
            `SELECT id_factura
             FROM factura
             WHERE id_pedido = ?`,
            [idPedido]
        );

        if (facturasExistentes.length) {
            throw new Error("PEDIDO_YA_FACTURADO");
        }

        const detalles = await facturacionRepository.obtenerDetallesPedido(
            connection,
            idPedido
        );

        if (!detalles.length) {
            throw new Error("PEDIDO_SIN_PRODUCTOS");
        }

        const subtotal = redondear(
            detalles.reduce(
                (acumulado, detalle) =>
                    acumulado +
                    Number(detalle.cantidad) *
                    Number(detalle.precio_unitario),
                0
            )
        );

        const descuento = 0;
        const impuesto = redondear(subtotal * 0.19);
        const total = redondear(subtotal - descuento + impuesto);

        const numero = `FAC-${Date.now()}-${idPedido}`;

        const idFactura = await facturacionRepository.crearFactura(
            connection,
            {
                id_pedido: idPedido,
                id_usuario: idUsuario,
                numero,
                subtotal,
                descuento,
                impuesto,
                total
            }
        );

        await facturacionRepository.actualizarEstadoPedido(
            connection,
            idPedido,
            "Facturado"
        );

        const tieneActivos = await pedidosRepository.tienePedidosActivos(
            connection,
            pedido.id_mesa,
            idPedido
        );

        if (!tieneActivos) {
            await pedidosRepository.actualizarMesaEstado(
                connection,
                pedido.id_mesa,
                "Disponible"
            );
        }

        await pedidosRepository.registrarAuditoria(connection, {
            id_usuario: idUsuario,
            accion: "FACTURA_GENERADA",
            entidad: "factura",
            id_entidad: idFactura,
            detalle: `Factura ${numero} generada para el pedido ${idPedido}`
        });

        await connection.commit();

        return {
            mensaje: "Factura generada correctamente",
            id_factura: idFactura,
            numero,
            subtotal,
            descuento,
            impuesto,
            total
        };

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

// Registrar un pago
async function registrarPago(conexion, idFactura, datos) {
    if (!validarId(idFactura)) {
        throw new Error("ID_INVALIDO");
    }

    const metodosPermitidos = [
        "Efectivo",
        "Tarjeta",
        "Transferencia",
        "Otro"
    ];

    const metodo = datos.metodo;
    const monto = Number(datos.monto);
    const idUsuario = datos.id_usuario;

    if (!metodosPermitidos.includes(metodo)) {
        throw new Error("METODO_PAGO_INVALIDO");
    }

    if (!Number.isFinite(monto) || monto <= 0) {
        throw new Error("MONTO_INVALIDO");
    }

    const connection = await conexion.getConnection();

    try {
        await connection.beginTransaction();

        await validarUsuario(connection, idUsuario);

        const [facturas] = await connection.execute(
            `SELECT id_factura, total, estado
             FROM factura
             WHERE id_factura = ?
             FOR UPDATE`,
            [idFactura]
        );

        if (!facturas.length) {
            throw new Error("FACTURA_NO_EXISTE");
        }

        const factura = facturas[0];

        if (factura.estado !== "Pendiente") {
            throw new Error("FACTURA_NO_PENDIENTE");
        }

        const pagos = await facturacionRepository.listarPagos(
            connection,
            idFactura
        );

        const totalPagado = redondear(
            pagos.reduce(
                (acumulado, pago) => acumulado + Number(pago.monto),
                0
            )
        );

        const saldo = redondear(Number(factura.total) - totalPagado);
        const montoPago = redondear(monto);

        if (montoPago > saldo) {
            throw new Error("PAGO_SUPERA_SALDO");
        }

        const idPago = await facturacionRepository.registrarPago(
            connection,
            {
                id_factura: idFactura,
                metodo,
                monto: montoPago
            }
        );

        const nuevoTotalPagado = redondear(totalPagado + montoPago);

        if (nuevoTotalPagado >= Number(factura.total)) {
            await facturacionRepository.actualizarEstadoFactura(
                connection,
                idFactura,
                "Pagada"
            );
        }

        await pedidosRepository.registrarAuditoria(connection, {
            id_usuario: idUsuario,
            accion: "PAGO_REGISTRADO",
            entidad: "factura",
            id_entidad: idFactura,
            detalle: `Pago registrado por ${montoPago} mediante ${metodo}`
        });

        await connection.commit();

        return {
            mensaje: "Pago registrado correctamente",
            id_pago: idPago,
            total_pagado: nuevoTotalPagado,
            saldo_pendiente: redondear(
                Number(factura.total) - nuevoTotalPagado
            )
        };

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

module.exports = {
    listarFacturas,
    obtenerFactura,
    listarPedidosPendientesFacturar,
    generarFactura,
    registrarPago
};
