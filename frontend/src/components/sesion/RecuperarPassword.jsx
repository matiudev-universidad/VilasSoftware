import { useEffect, useState } from 'react'
import { EMAIL_RE } from '../../lib/formato'
import { auth } from '../../services'
import { Button, Callout, Icon, Modal } from '../ui'

const DIGITOS = 6
const PASS_MIN = 12 // la política la valida Django; aquí solo se informa
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * Recuperar contraseña en 3 pasos (igual que la verificación en dos pasos):
 * 1) correo → 2) código de 6 dígitos (SIMULACIÓN: se muestra en pantalla, no hay servicio de correo)
 * → 3) si el código coincide se habilita escribir la contraseña nueva. Luego se vuelve al login.
 *
 * onClose(correoParaElLogin?)
 */
export function RecuperarPassword({ correoInicial = '', onClose }) {
  const [paso, setPaso] = useState('correo') // correo | codigo | nueva | listo
  const [correo, setCorreo] = useState(correoInicial)
  const [desafio, setDesafio] = useState(null)
  const [codigo, setCodigo] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [desde, setDesde] = useState(() => Date.now())
  const [ahora, setAhora] = useState(() => Date.now())

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const pasados = Math.floor((ahora - desde) / 1000)
  const vence = desafio ? Math.max(0, desafio.venceEn - pasados) : 0
  const reenviarEn = desafio ? Math.max(0, desafio.reenviarEn - pasados) : 0

  // Errores 409: la recuperación ya no sirve (código anulado o tiempo agotado) → volver al correo
  function reiniciar(mensaje) {
    setPaso('correo')
    setDesafio(null)
    setCodigo('')
    setNueva('')
    setRepetir('')
    setError(mensaje)
  }

  function nuevoDesafio(d) {
    setDesafio(d)
    setDesde(Date.now())
    setAhora(Date.now())
    setCodigo('')
    setError('')
  }

  async function pedirCodigo() {
    const c = correo.trim()
    if (!c) return setError('Ingresa tu correo.')
    if (!EMAIL_RE.test(c)) return setError('El formato del correo no es válido (ej: usuario@vilasmotors.cl).')
    setEnviando(true)
    try {
      nuevoDesafio(await auth.recuperar(c))
      setPaso('codigo')
    } catch (err) {
      setError(err.message)
    } finally {
      setEnviando(false)
    }
  }

  async function reenviar() {
    try {
      nuevoDesafio(await auth.reenviarCodigoRecuperacion())
    } catch (err) {
      if (err.status === 409) return reiniciar(err.message)
      setError(err.message)
    }
  }

  async function validar(valor = codigo) {
    if (valor.length !== DIGITOS) return setError(`Ingresa los ${DIGITOS} dígitos del código.`)
    setEnviando(true)
    try {
      await auth.validarCodigoRecuperacion(valor)
      setError('')
      setPaso('nueva')
    } catch (err) {
      if (err.status === 409) return reiniciar(err.message)
      setError(err.message)
      setCodigo('')
    } finally {
      setEnviando(false)
    }
  }

  async function cambiar() {
    if (nueva.length < PASS_MIN) return setError(`La contraseña debe tener al menos ${PASS_MIN} caracteres.`)
    if (nueva !== repetir) return setError('Las contraseñas nuevas no coinciden.')
    setEnviando(true)
    try {
      await auth.cambiarPasswordRecuperada(nueva, repetir)
      setError('')
      setPaso('listo')
    } catch (err) {
      if (err.status === 409) return reiniciar(err.message)
      setError(err.message)
    } finally {
      setEnviando(false)
    }
  }

  const alEnter = (fn) => (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      fn()
    }
  }
  const cargando = (texto) => <><span className="spinner" />{texto}</>

  if (paso === 'listo') {
    return (
      <Modal
        small
        titulo="Recuperar contraseña"
        onClose={() => onClose(correo.trim())}
        footer={
          <Button variant="primary" block icon="arrowLeft" onClick={() => onClose(correo.trim())}>
            Volver al inicio de sesión
          </Button>
        }
      >
        <div className="mail-sent">
          <svg className="check-anim" viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r="24" />
            <path d="M15 27l7 7 15-15" />
          </svg>
          <h3>Contraseña actualizada</h3>
          <p>Ya puedes iniciar sesión con tu nueva contraseña.</p>
        </div>
      </Modal>
    )
  }

  if (paso === 'nueva') {
    return (
      <Modal
        small
        titulo="Nueva contraseña"
        onClose={() => onClose()}
        error={error}
        footer={
          <>
            <Button onClick={() => onClose()}>Cancelar</Button>
            <Button variant="primary" onClick={cambiar} disabled={enviando}>
              {enviando ? cargando('Guardando…') : <><Icon name="check" />Cambiar contraseña</>}
            </Button>
          </>
        }
      >
        <Callout tipo="info" icon="lock">
          Código correcto. Mínimo <b>{PASS_MIN} caracteres</b> y al menos <b>un carácter especial</b> (ej: # $ % &amp; * !).
        </Callout>
        <label htmlFor="rp-nueva">Nueva contraseña</label>
        <input id="rp-nueva" type="password" autoComplete="new-password" value={nueva}
          onChange={(e) => { setNueva(e.target.value); setError('') }} />
        <label htmlFor="rp-repetir">Repetir nueva contraseña</label>
        <input id="rp-repetir" type="password" autoComplete="new-password" value={repetir}
          onChange={(e) => { setRepetir(e.target.value); setError('') }} onKeyDown={alEnter(cambiar)} />
      </Modal>
    )
  }

  if (paso === 'codigo') {
    return (
      <Modal
        small
        titulo="Recuperar contraseña"
        onClose={() => onClose()}
        error={error}
        footer={
          <>
            <Button onClick={() => onClose()}>Cancelar</Button>
            <Button variant="primary" onClick={() => validar()} disabled={enviando || vence === 0}>
              {enviando ? cargando('Verificando…') : <><Icon name="check" />Verificar código</>}
            </Button>
          </>
        }
      >
        <p className="muted">
          Enviamos un código de {DIGITOS} dígitos a <b>{desafio.correo}</b>. Ingrésalo para poder escribir una contraseña nueva.
        </p>

        <div className="correo-simulado" aria-live="polite">
          <div className="cs-head">
            <Icon name="mail" size={16} />
            <span>Correo simulado</span>
            <span className="cs-tag mono">SIN SERVICIO DE EMAIL</span>
          </div>
          <div className="cs-meta mono">
            <div><span>De:</span> no-responder@vilasmotors.cl</div>
            <div><span>Para:</span> {desafio.correo}</div>
            <div><span>Asunto:</span> Recuperar contraseña</div>
          </div>
          <p className="cs-texto">Tu código para restablecer tu contraseña es:</p>
          <div className="cs-codigo mono">{desafio.codigoSimulado}</div>
          <p className="cs-nota">Este recuadro reemplaza al correo que llegaría a tu bandeja de entrada.</p>
        </div>

        <label htmlFor="rp-codigo">Código de verificación</label>
        <input
          id="rp-codigo"
          className="input-codigo mono"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={DIGITOS}
          placeholder="••••••"
          value={codigo}
          disabled={enviando || vence === 0}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, DIGITOS)
            setCodigo(v)
            setError('')
            if (v.length === DIGITOS) validar(v) // al completar los 6 dígitos se verifica solo
          }}
          onKeyDown={alEnter(() => validar())}
        />

        <div className="codigo-pie small">
          <span className={vence === 0 ? 'txt-rojo' : 'muted'}>
            <Icon name="clock" size={14} /> {vence > 0 ? `Vence en ${mmss(vence)}` : 'El código venció'}
          </span>
          <button type="button" className="link-btn" onClick={reenviar} disabled={reenviarEn > 0}>
            {reenviarEn > 0 ? `Reenviar código (${reenviarEn} s)` : 'Reenviar código'}
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      small
      titulo="Recuperar contraseña"
      onClose={() => onClose()}
      error={error}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancelar</Button>
          <Button variant="primary" onClick={pedirCodigo} disabled={enviando}>
            {enviando ? cargando('Enviando…') : <><Icon name="send" />Enviar código</>}
          </Button>
        </>
      }
    >
      <p className="muted">
        Ingresa el correo de tu cuenta. Te enviaremos un código de {DIGITOS} dígitos para que puedas escribir una contraseña nueva.
      </p>
      <label htmlFor="fp-email">Correo</label>
      <div className="input-icon">
        <span className="i"><Icon name="mail" /></span>
        <input
          id="fp-email"
          type="email"
          placeholder="usuario@vilasmotors.cl"
          autoComplete="email"
          className={error ? 'invalid' : ''}
          value={correo}
          onChange={(e) => {
            setCorreo(e.target.value)
            setError('')
          }}
          onKeyDown={alEnter(pedirCodigo)}
        />
      </div>
    </Modal>
  )
}
