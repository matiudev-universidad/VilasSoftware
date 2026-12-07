/* Catálogos de solo lectura: categorías, destinos, insumos (Softland) y auditoría */
import { api } from './http'

export const getCategorias = () => api.get('/categorias/')
export const getDestinos = () => api.get('/destinos/')
export const getBase = async () => (await api.get('/base/')).base
export const getInsumos = () => api.get('/insumos/')
/** Stock con la bodega llena de un insumo (define cuándo pasa a "Stock crítico"). null = valor por defecto de la unidad */
export const editarStockCompleto = (codigo, stockCompleto) =>
  api.put(`/insumos/${encodeURIComponent(codigo)}/`, { stockCompleto })
export const getAuditoria = () => api.get('/auditoria/')

/** Cifras de la portada del login (equipos, destinos y dispositivos IoT) */
export const getResumenLogin = () => api.get('/resumen-login/')
