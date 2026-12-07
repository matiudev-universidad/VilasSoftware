import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import {
  BotonLimpiar, Button, Callout, Empty, Icon, Modal, Num, PageHead, SelectOrden, Status, compararTexto, useFiltros, useOrden,
  useToast,
} from '../components/ui'
import { fmt } from '../lib/formato'
import { catalogos, useConsulta } from '../services'

/* El estado lo calcula Django (reglas.estado_insumo):
   Sin stock (0) · Stock crítico (se consumió más de 1/3 del stock completo: de 100 quedan 65) · Disponible */
const ESTADOS = [['verde', 'Disponible'], ['naranja', 'Stock crítico'], ['rojo', 'Sin stock']]
const ORDEN_ESTADO = { rojo: 0, naranja: 1, verde: 2 }
const UNIDADES = { L: 'Litros (L)', un: 'Unidades (un)' }
const nombreUnidad = (u) => UNIDADES[u] || u
const pct = (i) => (i.stockCompleto ? i.stock / i.stockCompleto : 0)
/** Bajo este stock queda crítico (se consumió más de 1/3): 200 L → 133,3 L · 60 → 40 */
const limiteCritico = (completo) => fmt(Math.round(((completo * 2) / 3) * 10) / 10)

const COMPARAR = {
  codigo: (a, b) => compararTexto(a.codigo, b.codigo),
  nombre: (a, b) => compararTexto(a.nombre, b.nombre),
  stock: (a, b) => pct(a) - pct(b) || a.stock - b.stock,
  completo: (a, b) => a.stockCompleto - b.stockCompleto,
  estado: (a, b) => ORDEN_ESTADO[a.estado.color] - ORDEN_ESTADO[b.estado.color] || pct(a) - pct(b),
}
const VACIOS = { q: '', estado: '', unidad: '' }

/* Stock de insumos (bodega Softland simulada). Planificación no modifica el stock actual,
   pero sí define el stock completo de cada insumo para saber cuándo queda crítico. */
export default function Insumos() {
  const { puede } = useAuth()
  const { datos: todos } = useConsulta(() => catalogos.getInsumos())
  const f = useFiltros('insumos', VACIOS)
  const o = useOrden('insumos', COMPARAR, { col: 'codigo', asc: true })
  const [editando, setEditando] = useState(null)

  if (!todos) return null

  const { q, estado, unidad } = f.filtros
  const lista = o.aplicar(
    todos.filter((i) => {
      const t = q.trim().toLowerCase()
      return (
        (!t || `${i.codigo} ${i.nombre}`.toLowerCase().includes(t)) &&
        (!estado || i.estado.color === estado) &&
        (!unidad || i.unidad === unidad)
      )
    }),
  )
  const unidades = [...new Set(todos.map((i) => i.unidad))].sort(compararTexto)
  const cuenta = (c) => todos.filter((i) => i.estado.color === c).length
  const editable = puede('crudEquipos')

  return (
    <>
      <PageHead
        num="07 — Bodega"
        titulo="Stock de insumos"
        desc="Consulta al sistema de bodega (simulación de Softland): Planificación no modifica el stock actual. Un insumo pasa a «Stock crítico» cuando se consumió más de 1/3 de su stock completo (ej.: de 100 quedan 65), y a «Sin stock» en 0. Litros y unidades llevan su propio stock completo."
      />
      <div className="panel">
        <div className="panel-head">
          <div className="filters">
            <div className="input-icon">
              <span className="i"><Icon name="search" size={16} /></span>
              <input placeholder="Código o nombre del insumo…" value={q} onChange={(e) => f.set('q', e.target.value)} />
            </div>
            <select value={estado} onChange={(e) => f.set('estado', e.target.value)}>
              <option value="">Todos los estados</option>
              {ESTADOS.map(([c, t]) => (
                <option key={c} value={c}>{t} ({cuenta(c)})</option>
              ))}
            </select>
            <select value={unidad} onChange={(e) => f.set('unidad', e.target.value)}>
              <option value="">Litros y unidades</option>
              {unidades.map((u) => <option key={u} value={u}>{nombreUnidad(u)}</option>)}
            </select>
            <SelectOrden
              orden={o}
              opciones={[
                ['codigo', true, 'código'],
                ['nombre', true, 'nombre A → Z'],
                ['stock', true, 'menor % de stock'],
                ['stock', false, 'mayor % de stock'],
                ['estado', true, 'sin stock primero'],
              ]}
            />
            <BotonLimpiar hay={f.hay} onClick={f.limpiar} />
          </div>
          <span className="mono small muted">{String(lista.length).padStart(2, '0')} INSUMOS</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {o.th('codigo', 'Código')}
                {o.th('nombre', 'Insumo')}
                {o.th('stock', 'Stock actual', { style: { width: '28%' } })}
                {o.th('completo', 'Stock completo')}
                {o.th('estado', 'Estado')}
                {editable && <th />}
              </tr>
            </thead>
            <tbody>
              {lista.length ? (
                lista.map((i) => {
                  const c = i.estado.color
                  return (
                    <tr key={i.codigo} className={c === 'verde' ? '' : `row-${c}`}>
                      <td className="mono small">{i.codigo}</td>
                      <td>
                        <b>{i.nombre}</b>
                        <div className="small muted">{nombreUnidad(i.unidad)}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <Num valor={i.stock} unidad={i.unidad} />
                          <div className="bar stock-bar" style={{ flex: 1 }} title={`${Math.round(pct(i) * 100)}% del stock completo`}>
                            <span style={{ width: `${Math.min(100, pct(i) * 100)}%`, background: c === 'verde' ? 'var(--ink)' : `var(--${c === 'rojo' ? 'red' : 'orange'})` }} />
                            <i className="limite" style={{ left: `${(2 / 3) * 100}%` }} title="Límite de stock crítico (2/3)" />
                          </div>
                        </div>
                      </td>
                      <td>
                        <Num valor={i.stockCompleto} unidad={i.unidad} />
                        <div className="small muted">
                          {`crítico bajo ${limiteCritico(i.stockCompleto)}`}{!i.stockCompletoPropio && ' · por defecto'}
                        </div>
                      </td>
                      <td><Status color={c}>{i.estado.texto}</Status></td>
                      {editable && (
                        <td className="actions">
                          <Button size="sm" icon="edit" iconSize={15} onClick={() => setEditando(i)}>Stock completo</Button>
                        </td>
                      )}
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={editable ? 6 : 5}>
                    <Empty icon="search" size={28}>No hay insumos que coincidan con los filtros.</Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {editando && <ModalStockCompleto insumo={editando} onClose={() => setEditando(null)} />}
    </>
  )
}

/* Define el stock completo de un insumo (vacío = valor por defecto según litros o unidades) */
function ModalStockCompleto({ insumo, onClose }) {
  const toast = useToast()
  const [valor, setValor] = useState(insumo.stockCompletoPropio ? String(insumo.stockCompleto) : '')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const n = Number(valor)
  const limite = valor !== '' && n > 0 ? limiteCritico(n) : null

  async function guardar() {
    setGuardando(true)
    try {
      const r = await catalogos.editarStockCompleto(insumo.codigo, valor === '' ? null : n)
      onClose()
      toast(`${insumo.codigo}: ${r.estado.texto}`)
    } catch (err) {
      setError(err.message)
      setGuardando(false)
    }
  }

  return (
    <Modal
      small
      titulo="Stock completo"
      onClose={onClose}
      error={error}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" icon="check" onClick={guardar} disabled={guardando}>Guardar</Button>
        </>
      }
    >
      <p><b>{insumo.nombre}</b> <span className="mono small muted">{insumo.codigo}</span></p>
      <Callout tipo="info" icon="alert">
        Es el stock con la bodega llena. Si se consume más de 1/3 pasa a <b>Stock crítico</b>.
        Déjalo vacío para usar el valor por defecto de {insumo.unidad === 'L' ? 'los litros' : 'las unidades'}.
      </Callout>
      <label htmlFor="sc-valor">Stock completo ({insumo.unidad})</label>
      <input
        id="sc-valor"
        type="number"
        min="0"
        step="any"
        placeholder="Por defecto"
        value={valor}
        onChange={(e) => {
          setValor(e.target.value)
          setError('')
        }}
        onKeyDown={(e) => e.key === 'Enter' && guardar()}
      />
      <div className="mono small muted" style={{ marginTop: 6 }}>
        STOCK ACTUAL {fmt(insumo.stock)} {insumo.unidad}
        {limite != null && ` · CRÍTICO BAJO ${limite} ${insumo.unidad}`}
      </div>
    </Modal>
  )
}
