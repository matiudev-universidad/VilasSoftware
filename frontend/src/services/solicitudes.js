/* Lectura por QR: formulario público del operador, revisión de solicitudes y operadores autorizados */
import { api, urlApi } from './http'

/* ---------- Formulario público (sin sesión) ---------- */
/** Datos básicos del equipo del adhesivo: { codigo, nombre, tipo, patente, unidad, horometro, bloqueado, mensaje } */
export const getEquipoQR = (token) => api.get(`/qr/${encodeURIComponent(token)}/`)

/** Valida el RUT del operador y devuelve { rut, nombre } */
export const identificarOperador = (token, rut) => api.post(`/qr/${encodeURIComponent(token)}/operador/`, { rut })

/** Envía la lectura con la foto del horómetro (queda pendiente de revisión) */
export function enviarLectura(token, { rut, valor, foto }) {
  const datos = new FormData()
  datos.append('rut', rut)
  datos.append('valor', valor)
  datos.append('foto', foto, 'horometro.jpg')
  return api.postForm(`/qr/${encodeURIComponent(token)}/lectura/`, datos)
}

/* ---------- Revisión (Encargada de Planificación / administrador) ---------- */
export const getSolicitudes = () => api.get('/solicitudes/')
export const getPendientes = () => api.get('/solicitudes/pendientes/')
export const urlFoto = (id) => urlApi(`/solicitudes/${id}/foto/`)

/** Devuelve { ok, estado } | { ok: false, requiereMotivo } | { ok: false, incoherente, mensaje } */
export const aceptar = (id, { valor, motivo } = {}) => api.post(`/solicitudes/${id}/aceptar/`, { valor, motivo })
export const rechazar = (id, motivo) => api.post(`/solicitudes/${id}/rechazar/`, { motivo })

/* ---------- Operadores autorizados ---------- */
export const getOperadores = () => api.get('/operadores/')
export const crearOperador = (datos) => api.post('/operadores/', datos)
export const editarOperador = (id, datos) => api.put(`/operadores/${id}/`, datos)

/* ---------- Adhesivo QR del equipo ---------- */
export const getTokenQR = (equipoId) => api.get(`/equipos/${equipoId}/qr/`)
export const regenerarQR = (equipoId) => api.post(`/equipos/${equipoId}/qr/`)
/** Dirección que va dentro del QR */
export const urlLecturaQR = (token) => `${window.location.origin}/lectura/${token}`
