
const Facturacion = (() => {
    const API = "http://localhost:3000/api/facturas";

    let facturas = [];
    let pedidosPendientes = [];

    const $ = id => document.getElementById(id);

    const dinero = valor =>
        "$" + Number(valor || 0).toLocaleString("es-CO");

    const escapar = texto => String(texto ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[c]));

    // CONEXIÓN CON EL BACKEND
    async function solicitar(ruta = "", opciones = {}) {
        try {
            const token = localStorage.getItem("token");

            if (!token) {
                throw new Error("No hay una sesión iniciada.");
            }

            const respuesta = await fetch(`${API}${ruta}`, {
                ...opciones,
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                    ...(opciones.headers || {})
                }
            });

            const datos = await respuesta.json().catch(() => ({}));

            if (!respuesta.ok) {
                throw new Error(datos.error || "Error en la solicitud.");
            }

            return datos;

        } catch (error) {
            if (error.message.includes("Failed to fetch")) {
                throw new Error("No se pudo conectar con el servidor SIAR.");
            }

            throw error;
        }
    }

    // MOSTRAR MENSAJES
    function aviso(mensaje, correcto = true) {
        const alerta = $("alerta");

        if (!alerta) {
            alert(mensaje);
            return;
        }

        alerta.className = `alert alert-${correcto ? "success" : "danger"}`;
        alerta.textContent = mensaje;
        alerta.classList.remove("d-none");
    }

    function ocultarAviso() {
        const alerta = $("alerta");

        if (alerta) {
            alerta.classList.add("d-none");
        }
    }

    // CARGAR INFORMACIÓN
    async function cargarDatos() {
        facturas = await solicitar("");
        pedidosPendientes = await solicitar("/pedidos-pendientes");

        mostrarFacturas();
        mostrarPedidosPendientes();
        actualizarResumen();
    }

    // MOSTRAR FACTURAS
    function mostrarFacturas() {
        const tabla = $("listaFacturas");

        if (!tabla) return;

        if (!facturas.length) {
            tabla.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center py-4">
                        No hay facturas registradas.
                    </td>
                </tr>
            `;
            return;
        }

        tabla.innerHTML = facturas.map(f => `
            <tr>
                <td>${f.id_factura}</td>
                <td>${escapar(f.numero)}</td>
                <td>${f.id_pedido}</td>
                <td>${dinero(f.subtotal)}</td>
                <td>${dinero(f.impuesto)}</td>
                <td>${dinero(f.total)}</td>
                <td>
                    <span class="badge ${claseEstado(f.estado)}">
                        ${escapar(f.estado)}
                    </span>
                </td>
                <td>
                    <button class="btn btn-sm btn-outline-primary"
                        onclick="Facturacion.ver(${f.id_factura})">
                        Ver
                    </button>
                </td>
            </tr>
        `).join("");
    }

    function claseEstado(estado) {
        return estado === "Pagada"
            ? "bg-success"
            : estado === "Pendiente"
                ? "bg-warning text-dark"
                : "bg-secondary";
    }

    // RESUMEN
    function actualizarResumen() {
        const total = facturas.length;

        const pendientes = facturas.filter(
            f => f.estado === "Pendiente"
        ).length;

        const pagadas = facturas.filter(
            f => f.estado === "Pagada"
        ).length;

        if ($("totalFacturas")) {
            $("totalFacturas").textContent = total;
        }

        if ($("facturasPendientes")) {
            $("facturasPendientes").textContent = pendientes;
        }

        if ($("facturasPagadas")) {
            $("facturasPagadas").textContent = pagadas;
        }
    }

    // MOSTRAR PEDIDOS DISPONIBLES
    function mostrarPedidosPendientes() {
        const select = $("pedidoFacturar");

        if (!select) return;

        select.innerHTML = `
            <option value="">Seleccionar pedido</option>
            ${pedidosPendientes.map(p => `
                <option value="${p.id_pedido}">
                    Pedido #${p.id_pedido} - Mesa ${escapar(p.numero_mesa ?? p.id_mesa ?? "-")} - ${dinero(p.total)}
                </option>
            `).join("")}
        `;
    }

    // GENERAR FACTURA
    async function generarFactura(evento) {
        evento.preventDefault();
        ocultarAviso();

        const idPedido = Number($("pedidoFacturar").value);

        if (!idPedido) {
            aviso("Selecciona un pedido para generar la factura.", false);
            return;
        }

        try {
            const resultado = await solicitar("", {
                method: "POST",
                body: JSON.stringify({
                    id_pedido: idPedido
                })
            });

            aviso(`Factura ${resultado.numero} generada correctamente.`);

            $("formFactura").reset();

            await cargarDatos();

        } catch (error) {
            aviso(error.message, false);
        }
    }

    // CONSULTAR DETALLE
    async function ver(idFactura) {
        ocultarAviso();

        try {
            const factura = await solicitar(`/${idFactura}`);

            const pagos = factura.pagos || [];

            const totalPagado = pagos.reduce(
                (suma, pago) => suma + Number(pago.monto),
                0
            );

            const saldo = Number(factura.total) - totalPagado;

            $("detalleFactura").innerHTML = `
                <p><strong>Número:</strong> ${escapar(factura.numero)}</p>
                <p><strong>Pedido:</strong> ${factura.id_pedido}</p>
                <p><strong>Mesa:</strong> ${escapar(factura.mesa ?? "-")}</p>
                <p><strong>Usuario:</strong> ${escapar(factura.usuario ?? "-")}</p>
                <p><strong>Fecha:</strong> ${new Date(factura.fecha_hora).toLocaleString("es-CO")}</p>
                <hr>
                <p><strong>Subtotal:</strong> ${dinero(factura.subtotal)}</p>
                <p><strong>Descuento:</strong> ${dinero(factura.descuento)}</p>
                <p><strong>Impuesto:</strong> ${dinero(factura.impuesto)}</p>
                <p><strong>Total:</strong> ${dinero(factura.total)}</p>
                <p><strong>Total pagado:</strong> ${dinero(totalPagado)}</p>
                <p><strong>Saldo pendiente:</strong> ${dinero(saldo)}</p>
                <p><strong>Estado:</strong> ${escapar(factura.estado)}</p>
                <hr>
                <h6>Pagos registrados</h6>
                ${pagos.length ? pagos.map(p => `
                    <p>${escapar(p.metodo)}: ${dinero(p.monto)}</p>
                `).join("") : "<p>No hay pagos registrados.</p>"}
            `;

            const modal = bootstrap.Modal.getOrCreateInstance(
                $("modalDetalleFactura")
            );

            modal.show();

            if ($("pagoIdFactura")) {
                $("pagoIdFactura").value = factura.id_factura;
            }

            if ($("pagoMonto")) {
                $("pagoMonto").max = saldo > 0 ? saldo : "";
            }

            if ($("formPago")) {
                $("formPago").classList.toggle(
                    "d-none",
                    factura.estado !== "Pendiente"
                );
            }

        } catch (error) {
            aviso(error.message, false);
        }
    }

    // REGISTRAR PAGO
    async function registrarPago(evento) {
        evento.preventDefault();
        ocultarAviso();

        const idFactura = Number($("pagoIdFactura").value);
        const metodo = $("metodoPago").value;
        const monto = Number($("pagoMonto").value);

        if (!idFactura || !metodo || !Number.isFinite(monto) || monto <= 0) {
            aviso("Verifica los datos del pago.", false);
            return;
        }

        try {
            const resultado = await solicitar(`/${idFactura}/pagos`, {
                method: "POST",
                body: JSON.stringify({
                    metodo,
                    monto
                })
            });

            aviso(
                `Pago registrado. Saldo pendiente: ${dinero(resultado.saldo_pendiente)}`
            );

            $("formPago").reset();

            bootstrap.Modal.getOrCreateInstance(
                $("modalDetalleFactura")
            ).hide();

            await cargarDatos();

        } catch (error) {
            aviso(error.message, false);
        }
    }

    // INICIAR MÓDULO
    function iniciar() {
        if ($("formFactura")) {
            $("formFactura").addEventListener("submit", generarFactura);
        }

        if ($("formPago")) {
            $("formPago").addEventListener("submit", registrarPago);
        }

        cargarDatos().catch(error => aviso(error.message, false));
    }

    document.addEventListener("DOMContentLoaded", iniciar);

    return {
        ver
    };
})();
