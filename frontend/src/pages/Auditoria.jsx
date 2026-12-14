import { useState } from 'react'
import { Link } from 'react-router'
import {
  BotonLimpiar, Button, Campo, Empty, Icon, Modal, PageHead, Pager, SelectOrden, compararTexto, useFiltros, useOrden,
  usePaginacion,
} from '../components/ui'
import { fecha, fmt } from '../lib/formato'
import { catalogos, equiposApi, useConsulta } from '../services'

const VACIOS = { q: '', usuario: '', accion: '', desde: '', hasta: '' }

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const haceDias = (n) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return iso(d)
}
/* Períodos rápidos: ponen "Desde" y "Hasta" con un clic */
const PERIODOS = [
  ['Hoy', () => ({ desde: iso(new Date()), hasta: '' })],
  ['7 días', () => ({ desde: haceDias(7), hasta: '' })],
  ['30 días', () => ({ desde: haceDias(30), hasta: '' })],
]

/* Auditoría: quién hizo cada cambio y cuándo, con filtros por usuario, acción, texto y fechas */
export default function Auditoria() {
  const [abierto, setAbierto] = useState(null)
  const { datos: todos } = useConsulta(() => catalogos.getAuditoria())

  const f = useFiltros('auditoria', VACIOS)
  const o = useOrden(
    'auditoria',
    {
      fecha: (a, b) => compararTexto(a.fecha, b.fecha),
      usuario: (a, b) => compararTexto(a.usuario, b.usuario),
      accion: (a, b) => compararTexto(a.accion, b.accion),
    },
    { col: 'fecha', asc: false },
  )

  const { q, usuario, accion, desde, hasta } = f.filtros
  const t = q.trim().toLowerCase()
  const lista = o.aplicar(
    (todos || []).filter(
      (a) =>
        (!t || `${a.usuario} ${a.accion} ${a.detalle}`.toLowerCase().includes(t)) &&
        (!usuario || a.usuario === usuario) &&
        (!accion || a.accion === accion) &&
        (!desde || a.fecha.slice(0, 10) >= desde) &&
        (!hasta || a.fecha.slice(0, 10) <= hasta),
    ),
  )
  const pag = usePaginacion('auditoria', lista, JSON.stringify(f.filtros) + o.firma)

  if (!todos) return null

  const usuarios = [...new Set(todos.map((a) => a.usuario))].sort(compararTexto)
  const acciones = [...new Set(todos.map((a) => a.accion))].sort(compararTexto)
  const periodoActivo = PERIODOS.find(([, p]) => {
    const v = p()
    return v.desde === desde && v.hasta === hasta
  })?.[0]

  return (
    <>
      <PageHead num="09 — Trazabilidad" titulo="Auditoría" desc="Quién hizo cada cambio y cuándo. Las correcciones guardan el valor anterior." />
      <div className="panel">
        <div className="panel-head">
          <div className="filters con-etiquetas">
            <Campo etiqueta="Buscar">
              <div className="input-icon">
                <span className="i"><Icon name="search" size={16} /></span>
                <input placeholder="Texto, equipo o RUT…" value={q} onChange={(e) => f.set('q', e.target.value)} />
              </div>
            </Campo>
            <Campo etiqueta="Usuario">
              <select value={usuario} onChange={(e) => f.set('usuario', e.target.value)}>
                <option value="">Todos</option>
                {usuarios.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Acción">
              <select value={accion} onChange={(e) => f.set('accion', e.target.value)}>
                <option value="">Todas</option>
                {acciones.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Desde">
              <input type="date" value={desde} max={hasta || undefined} onChange={(e) => f.set('desde', e.target.value)} />
            </Campo>
            <Campo etiqueta="Hasta">
              <input type="date" value={hasta} min={desde || undefined} onChange={(e) => f.set('hasta', e.target.value)} />
            </Campo>
            <Campo etiqueta="Período rápido">
              <div className="chips periodos">
                {PERIODOS.map(([texto, p]) => (
                  <button key={texto} type="button" className={`chip ${periodoActivo === texto ? 'active' : ''}`} onClick={() => f.cambiar(p())}>
                    {texto}
                  </button>
                ))}
              </div>
            </Campo>
            <Campo etiqueta="Orden">
              <SelectOrden
                orden={o}
                opciones={[
                  ['fecha', false, 'más recientes'],
                  ['fecha', true, 'más antiguos'],
                  ['usuario', true, 'usuario'],
                  ['accion', true, 'acción'],
                ]}
              />
            </Campo>
            <BotonLimpiar hay={f.hay} onClick={f.limpiar} />
          </div>
          <span className="mono small muted">{String(lista.length).padStart(2, '0')} EVENTOS</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {o.th('fecha', 'Fecha y hora')}
                {o.th('usuario', 'Usuario')}
                {o.th('accion', 'Acción')}
                <th>Detalle</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length ? (
                pag.items.map((a, i) => (
                  <tr
                    key={pag.desde + i}
                    className="row-link"
                    tabIndex={0}
                    title="Abrir registro"
                    onClick={() => setAbierto(a)}
                    onKeyDown={(ev) => ev.key === 'Enter' && setAbierto(a)}
                  >
                    <td className="mono small" style={{ whiteSpace: 'nowrap' }}>{fecha(a.fecha)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{a.usuario}</td>
                    <td><b>{a.accion}</b></td>
                    <td>{a.detalle}</td>
                    <td className="actions">
                      <span className="btn btn-sm">
                        <Icon name="eye" size={15} />
                        Abrir
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5}>
                    <Empty icon="search" size={28}>No hay eventos que coincidan con los filtros.</Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager pag={pag} />
      </div>

      {abierto && <ModalAuditoria registro={abierto} onClose={() => setAbierto(null)} />}
    </>
  )
}

/** Detalle de un registro, con acceso a los equipos mencionados (modalAuditoria() del prototipo) */
function ModalAuditoria({ registro: a, onClose }) {
  const { datos: equipos } = useConsulta(() => equiposApi.getEquipos())
  // equipos mencionados en el detalle (ej: "VR143: 119.300 → 119.303 km")
  const eqs = (equipos || []).filter((e) => new RegExp(`\\b${e.codigo}\\b`).test(a.detalle))

  return (
    <Modal titulo="Registro de auditoría" onClose={onClose} footer={<Button onClick={onClose}>Cerrar</Button>}>
      <div className="spec spec-2">
        <div><span>Fecha y hora</span><b className="mono">{fecha(a.fecha)}</b></div>
        <div><span>Usuario</span><b>{a.usuario}</b></div>
        <div className="full"><span>Acción</span><b>{a.accion}</b></div>
        <div className="full"><span>Detalle</span><b style={{ fontWeight: 500 }}>{a.detalle}</b></div>
        {a.valorAnterior != null && (
          <div><span>Valor anterior</span><b className="mono">{fmt(a.valorAnterior)}</b></div>
        )}
      </div>
      {eqs.length > 0 && (
        <>
          <label>Equipo relacionado</label>
          <div className="aud-eqs">
            {eqs.map((e) => (
              <Link key={e.id} className="btn btn-sm" to={`/equipos/${e.id}`} onClick={onClose}>
                <Icon name="eye" size={15} />
                <span className="code">{e.codigo}</span> {e.nombre}
              </Link>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
