import { useState } from 'react'
import { Link } from 'react-router'
import {
  BotonLimpiar, Button, Callout, Campo, Empty, Icon, Modal, Pager, SelectOrden, Status, compararTexto, useFiltros, useOrden,
  usePaginacion, useToast,
} from '../components/ui'
import { fecha, fmt, formatearRut, rutValido } from '../lib/formato'
import { solicitudesApi, useConsulta } from '../services'

const VACIOS = { q: '', estado: '', envios: '' }
const ESTADOS = [['', 'Todos'], ['activo', 'Habilitados'], ['inactivo', 'Deshabilitados']]
const soloRut = (t) => String(t).toLowerCase().replace(/[^0-9k]/g, '')

/* Operadores de maquinaria autorizados a enviar lecturas por QR.
   No son usuarios del sistema: se identifican solo con su RUT, que debe estar aquí y habilitado. */
export default function Operadores() {
  const [editando, setEditando] = useState(null) // {} = nuevo
  const { datos: todos } = useConsulta(() => solicitudesApi.getOperadores())

  const f = useFiltros('operadores', VACIOS)
  const o = useOrden(
    'operadores',
    {
      nombre: (a, b) => compararTexto(a.nombre, b.nombre),
      rut: (a, b) => compararTexto(a.rut, b.rut),
      estado: (a, b) => b.activo - a.activo,
      enviadas: (a, b) => (a.enviadas ?? 0) - (b.enviadas ?? 0),
      ultima: (a, b) => compararTexto(a.ultimaEnviada, b.ultimaEnviada),
      creado: (a, b) => compararTexto(a.creado, b.creado),
    },
    { col: 'nombre', asc: true },
  )

  const { q, estado, envios } = f.filtros
  const t = q.trim().toLowerCase()
  const tRut = soloRut(t)
  const porTexto = (todos || []).filter(
    (op) =>
      (!t || op.nombre.toLowerCase().includes(t) || (tRut.length >= 3 && soloRut(op.rut).includes(tRut))) &&
      (!envios || (envios === 'con' ? op.enviadas > 0 : !op.enviadas)),
  )
  const cuenta = (e) => porTexto.filter((op) => !e || (e === 'activo') === op.activo).length
  const lista = o.aplicar(porTexto.filter((op) => !estado || (estado === 'activo') === op.activo))
  const pag = usePaginacion('operadores', lista, JSON.stringify(f.filtros) + o.firma)

  if (!todos) return null

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/solicitudes" className="eyebrow red" style={{ textDecoration: 'none' }}>
            <Icon name="arrowLeft" size={14} /> Volver a solicitudes de lectura
          </Link>
          <h1>Operadores autorizados</h1>
          <p>Solo estos RUT pueden enviar lecturas escaneando el QR de un equipo. Deshabilita a quien ya no deba enviarlas.</p>
        </div>
        <div className="head-actions">
          <Button variant="primary" icon="plus" onClick={() => setEditando({})}>Agregar operador</Button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div className="filters con-etiquetas">
            <Campo etiqueta="Estado">
              <div className="chips periodos">
                {ESTADOS.map(([valor, texto]) => (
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
                <input placeholder="Nombre o RUT…" value={q} onChange={(e) => f.set('q', e.target.value)} />
              </div>
            </Campo>
            <Campo etiqueta="Lecturas enviadas">
              <select value={envios} onChange={(e) => f.set('envios', e.target.value)}>
                <option value="">Todos</option>
                <option value="con">Con lecturas enviadas</option>
                <option value="sin">Sin lecturas enviadas</option>
              </select>
            </Campo>
            <Campo etiqueta="Orden">
              <SelectOrden
                orden={o}
                opciones={[
                  ['nombre', true, 'nombre A → Z'],
                  ['enviadas', false, 'más lecturas enviadas'],
                  ['ultima', false, 'envío más reciente'],
                  ['creado', false, 'agregados recientemente'],
                ]}
              />
            </Campo>
            <BotonLimpiar hay={f.hay} onClick={f.limpiar} />
          </div>
          <span className="mono small muted">{String(lista.length).padStart(2, '0')} OPERADORES</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {o.th('nombre', 'Nombre')}
                {o.th('rut', 'RUT')}
                {o.th('estado', 'Estado')}
                {o.th('enviadas', 'Lecturas enviadas')}
                {o.th('ultima', 'Último envío')}
                {o.th('creado', 'Agregado')}
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length ? (
                pag.items.map((op) => (
                  <tr key={op.id}>
                    <td><b>{op.nombre}</b></td>
                    <td className="mono">{formatearRut(op.rut)}</td>
                    <td>
                      <Status color={op.activo ? 'verde' : 'gris'}>{op.activo ? 'Habilitado' : 'Deshabilitado'}</Status>
                    </td>
                    <td className="mono">{fmt(op.enviadas ?? 0)}</td>
                    <td className="mono small">{fecha(op.ultimaEnviada)}</td>
                    <td className="mono small">{fecha(op.creado)}</td>
                    <td className="actions">
                      <Button size="sm" icon="edit" iconSize={15} onClick={() => setEditando(op)}>Editar</Button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7}>
                    <Empty icon="search" size={28}>No hay operadores que coincidan con los filtros.</Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager pag={pag} />
      </div>

      {editando && <ModalOperador operador={editando} onClose={() => setEditando(null)} />}
    </>
  )
}

function ModalOperador({ operador, onClose }) {
  const toast = useToast()
  const nuevo = !operador.id
  const [rut, setRut] = useState(operador.rut ? formatearRut(operador.rut) : '')
  const [nombre, setNombre] = useState(operador.nombre || '')
  const [activo, setActivo] = useState(operador.activo ?? true)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  async function guardar() {
    setError('')
    if (nuevo && !rutValido(rut)) return setError('El RUT no es válido. Revisa el número y el dígito verificador.')
    if (nombre.trim().length < 3) return setError('Ingresa el nombre completo del operador.')
    setGuardando(true)
    try {
      if (nuevo) await solicitudesApi.crearOperador({ rut, nombre, activo })
      else await solicitudesApi.editarOperador(operador.id, { nombre, activo })
      onClose()
      toast(nuevo ? 'Operador autorizado' : 'Operador actualizado')
    } catch (e) {
      setError(e.message)
      setGuardando(false)
    }
  }

  return (
    <Modal
      small
      titulo={nuevo ? 'Agregar operador' : 'Editar operador'}
      onClose={onClose}
      error={error}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" icon="check" onClick={guardar} disabled={guardando}>Guardar</Button>
        </>
      }
    >
      <label htmlFor="op-rut">RUT</label>
      <input
        id="op-rut"
        placeholder="12.345.678-9"
        value={rut}
        disabled={!nuevo}
        onChange={(e) => setRut(formatearRut(e.target.value))}
      />
      {!nuevo && <div className="mono small muted" style={{ marginTop: 6 }}>EL RUT NO SE CAMBIA: IDENTIFICA SUS SOLICITUDES</div>}
      <label htmlFor="op-nombre">Nombre completo</label>
      <input id="op-nombre" placeholder="Ej: Luis Contreras Araya" value={nombre} onChange={(e) => setNombre(e.target.value)} />
      <label className="check-line">
        <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
        <span>Habilitado para enviar lecturas</span>
      </label>
      {!activo && (
        <Callout tipo="warn" icon="alert">Mientras esté deshabilitado no podrá enviar lecturas. Sus solicitudes anteriores se conservan.</Callout>
      )}
    </Modal>
  )
}
