import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ESTADOS_SOLICITUD, ModalSolicitud, delta } from '../components/solicitudes/ModalSolicitud'
import {
  BotonLimpiar, Button, Campo, Empty, Icon, PageHead, Pager, SelectOrden, Status, compararTexto, useFiltros, useOrden,
  usePaginacion,
} from '../components/ui'
import { fecha, fmt, formatearRut, unidad } from '../lib/formato'
import { solicitudesApi, useConsulta } from '../services'

const VACIOS = { q: '', estado: 'pendiente', desde: '', hasta: '' }
const PESTANAS = [['pendiente', 'Pendientes'], ['aceptada', 'Aceptadas'], ['rechazada', 'Rechazadas'], ['', 'Todas']]

/* Solicitudes de lectura enviadas por los operadores escaneando el QR de los equipos sin telemetría.
   La Encargada de Planificación revisa cada una (foto vs. valor) y la acepta, modifica o rechaza. */
export default function Solicitudes() {
  const { puede } = useAuth()
  const [abierta, setAbierta] = useState(null)
  const revisa = puede('revisarSolicitudes')
  // Se vuelve a consultar sola cuando llega una solicitud nueva (VigilarSolicitudes en AppLayout)
  const { datos: todas } = useConsulta(() => solicitudesApi.getSolicitudes())

  const f = useFiltros('solicitudes', VACIOS)
  const o = useOrden(
    'solicitudes',
    {
      fecha: (a, b) => compararTexto(a.fecha, b.fecha) || a.id - b.id,
      equipo: (a, b) => compararTexto(a.codigo, b.codigo),
      patente: (a, b) => compararTexto(a.patente, b.patente),
      delta: (a, b) => a.delta - b.delta,
      rut: (a, b) => compararTexto(a.rut, b.rut),
    },
    { col: 'fecha', asc: false },
  )

  const { q, estado, desde, hasta } = f.filtros
  const t = q.trim().toLowerCase()
  const tRut = t.replace(/[^0-9k]/g, '')
  const porTexto = (todas || []).filter(
    (s) =>
      (!t ||
        `${s.codigo} ${s.nombre} ${s.patente} ${s.operador}`.toLowerCase().includes(t) ||
        (tRut.length >= 3 && s.rut.toLowerCase().replace(/[^0-9k]/g, '').includes(tRut))) &&
      (!desde || s.fecha.slice(0, 10) >= desde) &&
      (!hasta || s.fecha.slice(0, 10) <= hasta),
  )
  const cuenta = (e) => porTexto.filter((s) => !e || s.estado === e).length
  const lista = o.aplicar(porTexto.filter((s) => !estado || s.estado === estado))
  const pag = usePaginacion('solicitudes', lista, JSON.stringify(f.filtros) + o.firma)

  if (!todas) return null
  // Al abrir se usa la versión más reciente (la lista se actualiza sola después de revisar)
  const actual = abierta && todas.find((s) => s.id === abierta)

  return (
    <>
      <PageHead
        num="03 — Horómetros · Lecturas por QR"
        titulo="Solicitudes de lectura"
        desc={puede('revisarSolicitudes')
          ? 'Lecturas que enviaron los operadores escaneando el adhesivo QR de equipos sin telemetría. Revisa la foto y acepta, modifica o rechaza.'
          : 'Lecturas que enviaron los operadores escaneando el adhesivo QR. Solo la Encargada de Planificación y el administrador pueden aceptarlas o rechazarlas.'}
      >
        {puede('gestionarOperadores') && (
          <Button as={Link} to="/operadores" icon="users">Operadores autorizados</Button>
        )}
      </PageHead>

      <div className="panel">
        <div className="panel-head">
          <div className="filters con-etiquetas">
            <Campo etiqueta="Estado">
              <div className="chips periodos">
                {PESTANAS.map(([valor, texto]) => (
                  <button
                    key={texto}
                    type="button"
                    className={`chip ${estado === valor ? 'active' : ''}`}
                    onClick={() => f.set('estado', valor)}
                  >
                    {texto} <span className="n">{cuenta(valor)}</span>
                  </button>
                ))}
              </div>
            </Campo>
            <Campo etiqueta="Buscar">
              <div className="input-icon">
                <span className="i"><Icon name="search" size={16} /></span>
                <input placeholder="Código, patente, RUT u operador…" value={q} onChange={(e) => f.set('q', e.target.value)} />
              </div>
            </Campo>
            <Campo etiqueta="Desde">
              <input type="date" value={desde} max={hasta || undefined} onChange={(e) => f.set('desde', e.target.value)} />
            </Campo>
            <Campo etiqueta="Hasta">
              <input type="date" value={hasta} min={desde || undefined} onChange={(e) => f.set('hasta', e.target.value)} />
            </Campo>
            <Campo etiqueta="Orden">
              <SelectOrden
                orden={o}
                opciones={[
                  ['fecha', false, 'más recientes'],
                  ['fecha', true, 'más antiguas'],
                  ['equipo', true, 'equipo'],
                  ['delta', false, 'mayor cambio'],
                ]}
              />
            </Campo>
            <BotonLimpiar hay={f.hay} onClick={f.limpiar} />
          </div>
          <span className="mono small muted">{String(lista.length).padStart(2, '0')} SOLICITUDES</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {o.th('fecha', 'Enviada')}
                {o.th('equipo', 'Equipo')}
                {o.th('patente', 'Patente')}
                {o.th('delta', 'Cambio de horómetro')}
                {o.th('rut', 'RUT solicitante')}
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length ? (
                pag.items.map((s) => {
                  const u = unidad(s.unidad)
                  const [color, texto] = ESTADOS_SOLICITUD[s.estado]
                  return (
                    <tr
                      key={s.id}
                      className="row-link"
                      tabIndex={0}
                      title="Revisar solicitud"
                      onClick={() => setAbierta(s.id)}
                      onKeyDown={(ev) => ev.key === 'Enter' && setAbierta(s.id)}
                    >
                      <td className="mono small" style={{ whiteSpace: 'nowrap' }}>{fecha(s.fecha)}</td>
                      <td>
                        <span className="code">{s.codigo}</span>
                        <div className="small muted">{s.nombre}</div>
                      </td>
                      <td className="mono">{s.patente || '—'}</td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {fmt(s.valorAnterior)} → <b>{fmt(s.valor)}</b> {u}
                        <div className={`small ${s.delta < 0 ? 'sol-negativo' : 'muted'}`}>{delta(s.delta, u)}</div>
                      </td>
                      <td>
                        <span className="mono">{formatearRut(s.rut)}</span>
                        <div className="small muted">{s.operador}</div>
                      </td>
                      <td><Status color={color}>{texto}</Status></td>
                      <td className="actions">
                        <span className="btn btn-sm">
                          <Icon name={s.estado === 'pendiente' && revisa ? 'check' : 'eye'} size={15} />
                          {s.estado === 'pendiente' && revisa ? 'Revisar' : 'Ver'}
                        </span>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={7}>
                    <Empty icon={estado === 'pendiente' && !f.hay ? 'checkCircle' : 'search'} size={28}>
                      {estado === 'pendiente' && !t && !desde && !hasta
                        ? 'No hay solicitudes pendientes de revisión.'
                        : 'No hay solicitudes que coincidan con los filtros.'}
                    </Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager pag={pag} />
      </div>

      {actual && <ModalSolicitud key={actual.id} solicitud={actual} onClose={() => setAbierta(null)} />}
    </>
  )
}
