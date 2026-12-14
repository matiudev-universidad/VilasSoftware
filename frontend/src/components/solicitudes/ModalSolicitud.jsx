import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../auth/AuthContext'
import { fecha, fmt, formatearRut, unidad } from '../../lib/formato'
import { solicitudesApi } from '../../services'
import { Button, Callout, Icon, Modal, Status, useConfirmar, useToast } from '../ui'

export const ESTADOS_SOLICITUD = {
  pendiente: ['amarillo', 'Pendiente'],
  aceptada: ['verde', 'Aceptada'],
  rechazada: ['rojo', 'Rechazada'],
}

/** "+12 h" / "−3 h" */
export const delta = (n, u) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${fmt(Math.abs(n))} ${u}`

/**
 * Revisión de una solicitud de lectura enviada por QR.
 * La Encargada compara la foto con el valor: acepta, acepta con el valor modificado (con motivo) o rechaza (con motivo).
 * Al aceptar, el servidor comprueba que el valor sea coherente con las lecturas anteriores antes de registrarlo.
 * Cada decisión se confirma una segunda vez. Los roles que solo ven solicitudes (asistente, practicante) la abren en modo lectura.
 */
export function ModalSolicitud({ solicitud: s, onClose }) {
  const toast = useToast()
  const confirmar = useConfirmar()
  const { puede } = useAuth()
  const u = unidad(s.unidad)
  const pendiente = s.estado === 'pendiente'
  const revisa = pendiente && puede('revisarSolicitudes')

  const [valor, setValor] = useState(String(s.valor))
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [incoherente, setIncoherente] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [fotoError, setFotoError] = useState(false)

  const numero = valor === '' ? null : Number(valor)
  const modificada = numero != null && numero !== s.valor
  const menor = numero != null && numero < s.horometroActual
  const cambioSistema = s.horometroActual !== s.valorAnterior
  const pideMotivo = modificada || menor

  async function aceptar() {
    setError('')
    setIncoherente('')
    if (numero == null || Number.isNaN(numero) || numero < 0) return setError('Ingresa un valor válido.')
    if (pideMotivo && !motivo.trim()) {
      return setError(modificada ? 'Indica el motivo de la modificación.' : 'Indica el motivo de la corrección.')
    }
    const ok = await confirmar({
      titulo: modificada ? 'Confirmar modificación' : 'Confirmar lectura',
      mensaje: modificada
        ? `¿Registrar ${fmt(numero)} ${u} en ${s.codigo} en lugar de los ${fmt(s.valor)} ${u} que declaró ${s.operador}? Motivo: ${motivo.trim()}`
        : menor
          ? `¿Registrar ${fmt(numero)} ${u} en ${s.codigo} como corrección? Es menor al horómetro actual (${fmt(s.horometroActual)} ${u}).`
          : `¿Registrar ${fmt(numero)} ${u} en ${s.codigo}? El horómetro pasará de ${fmt(s.horometroActual)} a ${fmt(numero)} ${u}.`,
      confirmar: modificada ? 'Sí, aceptar con cambios' : 'Sí, aceptar',
    })
    if (!ok) return
    setGuardando(true)
    try {
      const r = await solicitudesApi.aceptar(s.id, { valor: modificada ? numero : undefined, motivo: motivo.trim() })
      if (r.incoherente) {
        setIncoherente(r.mensaje)
        return
      }
      if (r.requiereMotivo) {
        setError('Indica el motivo: el valor es menor a la última lectura o fue modificado.')
        return
      }
      onClose()
      toast(`Lectura de ${s.codigo} registrada: ${fmt(numero)} ${u}`)
    } catch (e) {
      setError(e.message)
    } finally {
      setGuardando(false)
    }
  }

  async function rechazar() {
    setError('')
    if (!motivo.trim()) return setError('Indica el motivo del rechazo.')
    const ok = await confirmar({
      titulo: 'Confirmar rechazo',
      mensaje: `¿Rechazar la lectura de ${fmt(s.valor)} ${u} que envió ${s.operador} para ${s.codigo}? El horómetro no cambiará. Motivo: ${motivo.trim()}`,
      confirmar: 'Sí, rechazar',
      peligro: true,
    })
    if (!ok) return
    setGuardando(true)
    try {
      await solicitudesApi.rechazar(s.id, motivo.trim())
      onClose()
      toast(`Solicitud de ${s.codigo} rechazada`, 'err')
    } catch (e) {
      setError(e.message)
      setGuardando(false)
    }
  }

  const [color, texto] = ESTADOS_SOLICITUD[s.estado]

  return (
    <Modal
      wide
      titulo="Solicitud de lectura"
      onClose={onClose}
      error={error}
      footer={
        revisa ? (
          <>
            <Button onClick={onClose}>Cancelar</Button>
            <Button variant="danger" icon="x" onClick={rechazar} disabled={guardando}>Rechazar</Button>
            <Button variant="primary" icon="check" onClick={aceptar} disabled={guardando}>
              {modificada ? 'Aceptar con cambios' : 'Aceptar'}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Cerrar</Button>
        )
      }
    >
      <div className="sol-grid">
        <div className="sol-foto">
          {fotoError ? (
            <div className="sol-foto-vacia"><Icon name="camera" size={28} />La foto no está disponible.</div>
          ) : (
            <a href={solicitudesApi.urlFoto(s.id)} target="_blank" rel="noreferrer" title="Abrir la foto en tamaño completo">
              <img src={solicitudesApi.urlFoto(s.id)} alt={`Horómetro de ${s.codigo}`} onError={() => setFotoError(true)} />
            </a>
          )}
          <div className="mono small muted">Compara la foto con el valor declarado. Clic para ampliar.</div>
        </div>

        <div>
          <div className="sol-declarado">
            <span className="mono small muted">DECLARADO POR EL OPERADOR</span>
            <div><span className="num">{fmt(s.valor)}</span> <span className="unit">{u}</span></div>
            <span className="mono small">
              Antes {fmt(s.valorAnterior)} {u} · <b>{delta(s.delta, u)}</b>
            </span>
          </div>
          <div className="spec spec-2">
            <div>
              <span>Equipo</span>
              <b>
                <Link to={`/equipos/${s.equipoId}`} onClick={onClose} className="code">{s.codigo}</Link>
              </b>
            </div>
            <div><span>Patente</span><b className="mono">{s.patente || '—'}</b></div>
            <div className="full"><span>Máquina</span><b>{s.nombre} · {s.tipo}</b></div>
            <div><span>Operador</span><b>{s.operador}</b></div>
            <div><span>RUT</span><b className="mono">{formatearRut(s.rut)}</b></div>
            <div><span>Enviada</span><b className="mono">{fecha(s.fecha)}</b></div>
            <div><span>Estado</span><b><Status color={color}>{texto}</Status></b></div>
          </div>
        </div>
      </div>

      {s.conTelemetria && (
        <Callout tipo="info" icon="antenna">
          Este equipo tiene un dispositivo de telemetría vinculado (estaba sin señal cuando se envió la lectura).
        </Callout>
      )}

      {pendiente && !revisa && (
        <Callout tipo="info" icon="eye">
          Pendiente de revisión. Solo la Encargada de Planificación o el administrador pueden aceptarla, modificarla o rechazarla.
        </Callout>
      )}
      {pendiente ? (
        revisa && <>
          {cambioSistema && (
            <Callout tipo="warn" icon="alert">
              Desde el envío, el horómetro del sistema cambió a <b>{fmt(s.horometroActual)} {u}</b>.
            </Callout>
          )}
          {incoherente && <Callout tipo="err" icon="alert">{incoherente}</Callout>}

          <label htmlFor="sol-valor">Valor a registrar ({u})</label>
          <input
            id="sol-valor"
            type="number"
            min="0"
            step="any"
            value={valor}
            onChange={(e) => {
              setValor(e.target.value)
              setIncoherente('')
            }}
          />
          <div className="mono small muted" style={{ marginTop: 6 }}>
            HORÓMETRO ACTUAL DEL SISTEMA: {fmt(s.horometroActual)} {u}
            {modificada && <> · MODIFICADO (EL OPERADOR DECLARÓ {fmt(s.valor)})</>}
          </div>
          {menor && (
            <Callout tipo="warn" icon="alert">
              El valor es <b>menor</b> al horómetro actual. Solo se acepta como <b>corrección</b> con motivo, y queda en la auditoría.
            </Callout>
          )}

          <label htmlFor="sol-motivo">
            Motivo {pideMotivo ? '*' : '(obligatorio para rechazar)'}
          </label>
          <textarea
            id="sol-motivo"
            placeholder={
              modificada ? 'Ej: la foto muestra 3.428, el operador escribió 3.482'
                : menor ? 'Ej: horómetro reemplazado por falla'
                  : 'Ej: foto borrosa, no se leen los números'
            }
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </>
      ) : (
        <div className="spec spec-2">
          <div><span>Revisada por</span><b>{s.revisadoPor || '—'}</b></div>
          <div><span>Fecha de revisión</span><b className="mono">{fecha(s.fechaRevision)}</b></div>
          {s.estado === 'aceptada' && (
            <div className="full">
              <span>Valor registrado</span>
              <b className="mono">
                {fmt(s.valorAprobado)} {u}
                {s.valorAprobado !== s.valor && <span className="muted"> (el operador declaró {fmt(s.valor)})</span>}
              </b>
            </div>
          )}
          {s.motivo && <div className="full"><span>Motivo</span><b style={{ fontWeight: 500 }}>{s.motivo}</b></div>}
        </div>
      )}
    </Modal>
  )
}
