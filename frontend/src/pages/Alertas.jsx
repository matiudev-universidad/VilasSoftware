import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { TablaAlertas } from '../components/alertas/TablaAlertas'
import { ModalGestion, ModalIncidencia } from '../components/alertas/ModalesAlerta'
import { ModalLectura } from '../components/lecturas/ModalLectura'
import { ModalMantencion } from '../components/mantenciones/ModalMantencion'
import {
  BotonLimpiar, Button, Icon, PageHead, Pager, SelectOrden, compararTexto, useFiltros, useOrden, usePaginacion, useToast,
} from '../components/ui'
import { ESTADOS_EQUIPO, compararCodigo } from '../lib/formato'
import { alertasApi, catalogos, useConsulta } from '../services'

/* Un chip por estado. Son excluyentes (cada equipo está en uno solo), así la suma da el total */
const CHIPS = [['todas', 'Todas', () => true], ...ESTADOS_EQUIPO.map(([c, t]) => [c, t, (a) => a.nivel === c])]
const NIVEL = { gris: 0, rojo: 1, naranja: 2, amarillo: 3, verde: 4 }

/* La gestión es aparte de los estados: solo aplica a por vencer, crítica y vencida */
const necesitaGestion = (a) => a.tipo === 'mantencion' && a.nivel !== 'verde'
const GESTION = {
  gestion: (a) => !!a.gestion,
  sinGestion: (a) => necesitaGestion(a) && !a.gestion,
}

const COMPARAR = {
  nivel: (a, b) => NIVEL[a.nivel] - NIVEL[b.nivel] || a.estado.restante - b.estado.restante,
  codigo: (a, b) => compararCodigo(a.equipo, b.equipo),
  lectura: (a, b) => a.equipo.horometro - b.equipo.horometro,
  proxima: (a, b) => a.estado.proxima - b.estado.proxima,
  restante: (a, b) => a.estado.restante - b.estado.restante,
  categoria: (a, b) => compararTexto(a.equipo.categoria, b.equipo.categoria),
  destino: (a, b) => compararTexto(a.equipo.destino, b.equipo.destino),
}

const VACIOS = { nivel: 'todas', q: '', cat: '', dest: '', gest: '' }

/* Alertas del sistema (vAlertas() del prototipo + filtros, orden y limpieza) */
export default function Alertas() {
  const { puede } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [modal, setModal] = useState(null) // { tipo: 'gestion'|'incidencia'|'mantencion'|'lectura', id }

  // Desde el panel llega ?nivel=rojo o ?nivel=naranja
  const f = useFiltros('alertas', VACIOS, { nivel: params.get('nivel') })
  const o = useOrden('alertas', COMPARAR, { col: 'nivel', asc: true })
  useEffect(() => {
    if (params.has('nivel')) navigate('/alertas', { replace: true })
  }, [params, navigate])

  const { datos: todas } = useConsulta(() => alertasApi.getAlertas())
  const { datos: categorias } = useConsulta(() => catalogos.getCategorias())
  const { datos: destinos } = useConsulta(() => catalogos.getDestinos())

  const { nivel, q, cat, dest, gest } = f.filtros
  // Primero los filtros de búsqueda/categoría/destino/gestión; los chips cuentan sobre ese resultado
  const base = (todas || []).filter((a) => {
    const e = a.equipo
    const t = q.trim().toLowerCase()
    return (
      (!t || `${e.codigo} ${e.nombre} ${e.marca} ${e.modelo} ${e.cliente}`.toLowerCase().includes(t)) &&
      (!cat || e.categoria === cat) &&
      (!dest || e.destino === dest) &&
      (!gest || GESTION[gest](a))
    )
  })
  const predicado = (CHIPS.find((c) => c[0] === nivel) || CHIPS[0])[2]
  const lista = o.aplicar(base.filter(predicado))
  const pag = usePaginacion('alertas', lista, JSON.stringify(f.filtros) + o.firma)

  if (!todas || !categorias || !destinos) return null

  async function reabrir(equipoId) {
    try {
      await alertasApi.quitarGestion(equipoId)
      toast('Alerta reabierta')
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  const acciones = (a) => (
    <>
      {a.tipo === 'inconsistente' && puede('registrarLectura') && (
        <Button size="sm" variant="dark" icon="alert" iconSize={15} onClick={() => setModal({ tipo: 'incidencia', id: a.incidencia.id })}>
          Revisar
        </Button>
      )}
      {a.tipo === 'sinLectura' && puede('registrarLectura') && (
        <Button size="sm" variant="dark" icon="gauge" iconSize={15} onClick={() => setModal({ tipo: 'lectura', id: a.equipo.id })}>
          Registrar lectura
        </Button>
      )}
      {necesitaGestion(a) && puede('gestionarAlertas') && (a.gestion ? (
        <Button size="sm" icon="refresh" iconSize={15} onClick={() => reabrir(a.equipo.id)}>Reabrir</Button>
      ) : (
        <Button size="sm" icon="check" iconSize={15} onClick={() => setModal({ tipo: 'gestion', id: a.equipo.id })}>En gestión</Button>
      ))}
      {necesitaGestion(a) && puede('registrarMantencion') && (
        <Button size="sm" variant="primary" icon="wrench" iconSize={15} onClick={() => setModal({ tipo: 'mantencion', id: a.equipo.id })}>
          Mantención
        </Button>
      )}
    </>
  )

  const cerrar = () => setModal(null)
  const catsConAlertas = categorias.filter((c) => todas.some((a) => a.equipo.categoria === c.codigo))
  const destConAlertas = destinos.filter((d) => todas.some((a) => a.equipo.destino === d.nombre))

  return (
    <>
      <PageHead
        num="04 — Alertas"
        titulo="Alertas del sistema"
        desc="Estado de cada equipo según su lectura actual y la lectura a la que le toca la próxima mantención (aviso: 50 h maquinaria · 300 km camionetas · 1.000 km transporte). Cada equipo está en un solo estado, así los totales cuadran. Restante positivo = lo que queda; negativo = exceso."
      />
      <div className="panel corner">
        <div className="panel-head">
          <div className="chips">
            {CHIPS.map(([k, texto, ok]) => (
              <button key={k} type="button" className={`chip ${nivel === k ? 'active' : ''}`} onClick={() => f.set('nivel', k)}>
                {texto}
                <span className="n">{base.filter(ok).length}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="panel-head">
          <div className="filters">
            <div className="input-icon">
              <span className="i"><Icon name="search" size={16} /></span>
              <input placeholder="Código, nombre, marca, cliente…" value={q} onChange={(e) => f.set('q', e.target.value)} />
            </div>
            <select value={cat} onChange={(e) => f.set('cat', e.target.value)}>
              <option value="">Todas las categorías</option>
              {catsConAlertas.map((c) => (
                <option key={c.codigo} value={c.codigo}>{c.codigo} · {c.nombre}</option>
              ))}
            </select>
            <select value={dest} onChange={(e) => f.set('dest', e.target.value)}>
              <option value="">Todos los destinos</option>
              {destConAlertas.map((d) => (
                <option key={d.nombre} value={d.nombre}>{d.nombre}</option>
              ))}
            </select>
            <select value={gest} onChange={(e) => f.set('gest', e.target.value)} title="Solo aplica a por vencer, críticas y vencidas">
              <option value="">Gestión: todas</option>
              <option value="gestion">En gestión ({(todas || []).filter(GESTION.gestion).length})</option>
              <option value="sinGestion">Sin gestionar ({(todas || []).filter(GESTION.sinGestion).length})</option>
            </select>
            <SelectOrden
              orden={o}
              opciones={[
                ['nivel', true, 'más urgentes primero'],
                ['restante', true, 'menor restante'],
                ['restante', false, 'mayor restante'],
                ['codigo', true, 'código A → Z'],
                ['categoria', true, 'categoría'],
                ['destino', true, 'destino'],
              ]}
            />
            <BotonLimpiar hay={f.hay} onClick={f.limpiar} />
          </div>
          <span className="mono small muted">{String(lista.length).padStart(2, '0')} EQUIPOS</span>
        </div>
        <TablaAlertas lista={pag.items} acciones={acciones} th={o.th} />
        <Pager pag={pag} />
      </div>

      {modal?.tipo === 'gestion' && <ModalGestion equipo={todas.find((a) => a.equipo.id === modal.id)?.equipo} onClose={cerrar} />}
      {modal?.tipo === 'incidencia' && <ModalIncidencia id={modal.id} onClose={cerrar} />}
      {modal?.tipo === 'mantencion' && <ModalMantencion equipoId={modal.id} onClose={cerrar} />}
      {modal?.tipo === 'lectura' && <ModalLectura equipoId={modal.id} onClose={cerrar} />}
    </>
  )
}
