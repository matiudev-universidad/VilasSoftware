import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { Callout, Icon } from '../components/ui'
import { fmt, formatearRut, rutValido, unidad } from '../lib/formato'
import { solicitudesApi } from '../services'

/* Lado mayor de la foto al comprimirla en el teléfono: legible para revisar el horómetro y liviana con mala señal */
const LADO_MAX = 1600
const CLAVE_RUT = 'vilas:rut-operador'

/** Reduce la foto a JPEG antes de subirla. Si el navegador no puede leerla, se envía la original. */
async function comprimir(archivo) {
  try {
    const img = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
    const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * escala)
    canvas.height = Math.round(img.height * escala)
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82))
    return blob || archivo
  } catch {
    return archivo
  }
}

/* Formulario público que se abre al escanear el adhesivo QR del equipo (sin iniciar sesión).
   El operador se identifica con su RUT autorizado, informa el horómetro y adjunta una foto.
   La lectura queda pendiente hasta que Planificación la revisa. */
export default function LecturaQR() {
  const { token } = useParams()
  const [equipo, setEquipo] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')

  const [rut, setRut] = useState(() => localStorage.getItem(CLAVE_RUT) || '')
  const [operador, setOperador] = useState(null)
  const [verificando, setVerificando] = useState(false)
  const [errorRut, setErrorRut] = useState('')

  const [valor, setValor] = useState('')
  const [foto, setFoto] = useState(null) // { blob, url }
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [enviada, setEnviada] = useState(null)
  const camara = useRef(null)

  useEffect(() => {
    solicitudesApi.getEquipoQR(token).then(setEquipo).catch((e) => setErrorCarga(e.message))
  }, [token])

  // Libera la vista previa de la foto anterior
  useEffect(() => () => foto && URL.revokeObjectURL(foto.url), [foto])

  async function verificar(texto = rut) {
    setErrorRut('')
    if (!rutValido(texto)) {
      setErrorRut('El RUT no es válido. Revisa el número y el dígito verificador.')
      return
    }
    setVerificando(true)
    try {
      const op = await solicitudesApi.identificarOperador(token, texto)
      setOperador(op)
      localStorage.setItem(CLAVE_RUT, formatearRut(texto))
    } catch (e) {
      setErrorRut(e.message)
    } finally {
      setVerificando(false)
    }
  }

  // Si el teléfono ya recuerda el RUT del operador, se valida solo al abrir
  const autoVerificado = useRef(false)
  useEffect(() => {
    if (equipo && !equipo.bloqueado && rut && !autoVerificado.current) {
      autoVerificado.current = true
      if (rutValido(rut)) verificar(rut)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipo])

  function cambiarOperador() {
    setOperador(null)
    setRut('')
    localStorage.removeItem(CLAVE_RUT)
  }

  async function elegirFoto(e) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    const blob = await comprimir(archivo)
    setFoto({ blob, url: URL.createObjectURL(blob) })
    setError('')
  }

  async function enviar(e) {
    e.preventDefault()
    setError('')
    if (valor === '' || Number(valor) < 0) return setError('Ingresa la lectura que marca el horómetro.')
    if (!foto) return setError('Toma una foto del horómetro.')
    setEnviando(true)
    try {
      await solicitudesApi.enviarLectura(token, { rut: operador.rut, valor, foto: foto.blob })
      setEnviada({ valor: Number(valor), fecha: new Date() })
    } catch (err) {
      setError(err.message)
    } finally {
      setEnviando(false)
    }
  }

  function otraLectura() {
    setEnviada(null)
    setValor('')
    setFoto(null)
  }

  const u = equipo ? unidad(equipo.unidad) : ''
  const nuevo = valor === '' ? null : Number(valor)
  const menor = equipo && nuevo != null && nuevo < equipo.horometro

  return (
    <section id="lectura-qr">
      <header className="lq-head">
        <div className="logo-mark sm">VM</div>
        <div>
          <div className="brand-name">Vila's Motor</div>
          <div className="brand-sub mono">REGISTRO DE HORÓMETRO</div>
        </div>
      </header>
      <div className="hazard lq-hazard" aria-hidden="true" />

      <main className="lq-body">
        {errorCarga && (
          <Callout tipo="err" icon="alert">{errorCarga}</Callout>
        )}

        {equipo && (
          <div className="lq-equipo">
            <div className="eyebrow red">Equipo escaneado</div>
            <div className="lq-eq-titulo">
              <span className="code">{equipo.codigo}</span>
              <h1>{equipo.nombre}</h1>
            </div>
            <div className="spec spec-2">
              <div><span>Tipo</span><b>{equipo.tipo}</b></div>
              <div><span>Patente</span><b className="mono">{equipo.patente || '—'}</b></div>
              <div className="full">
                <span>Última lectura registrada</span>
                <b className="mono">{fmt(equipo.horometro)} {u}</b>
              </div>
            </div>
          </div>
        )}

        {equipo?.bloqueado && <Callout tipo="info" icon="antenna">{equipo.mensaje}</Callout>}

        {equipo && !equipo.bloqueado && enviada && (
          <div className="lq-listo">
            <Icon name="checkCircle" size={44} />
            <h2>Lectura enviada</h2>
            <p>
              <b className="mono">{fmt(enviada.valor)} {u}</b> para <b>{equipo.codigo}</b>, enviada a las{' '}
              {enviada.fecha.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}.
            </p>
            <p className="muted">Quedó pendiente de revisión por Planificación. Ya puedes cerrar esta página.</p>
            <button type="button" className="btn btn-block" onClick={otraLectura}>Enviar otra lectura</button>
          </div>
        )}

        {equipo && !equipo.bloqueado && !enviada && (
          <form className="lq-form" noValidate onSubmit={enviar}>
            {/* Paso 1: identificación */}
            <div className="lq-paso">
              <span className="lq-num">1</span>
              <h2>Identifícate</h2>
            </div>
            {operador ? (
              <div className="lq-operador">
                <Icon name="user" size={20} />
                <div>
                  <b>{operador.nombre}</b>
                  <span className="mono small muted">{formatearRut(operador.rut)}</span>
                </div>
                <button type="button" className="link-btn" onClick={cambiarOperador}>No soy yo</button>
              </div>
            ) : (
              <>
                <label htmlFor="lq-rut">Tu RUT</label>
                <div className="lq-fila">
                  <input
                    id="lq-rut"
                    inputMode="text"
                    autoComplete="off"
                    placeholder="12.345.678-9"
                    value={rut}
                    onChange={(e) => {
                      setRut(formatearRut(e.target.value))
                      setErrorRut('')
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), verificar())}
                  />
                  <button type="button" className="btn btn-dark" onClick={() => verificar()} disabled={verificando || !rut}>
                    {verificando ? 'Verificando…' : 'Continuar'}
                  </button>
                </div>
                <div className="form-error">{errorRut}</div>
              </>
            )}

            {operador && (
              <>
                {/* Paso 2: lectura */}
                <div className="lq-paso">
                  <span className="lq-num">2</span>
                  <h2>Lectura del horómetro</h2>
                </div>
                <label htmlFor="lq-valor">Lo que marca ahora ({u === 'km' ? 'kilómetros' : 'horas'})</label>
                <div className="lq-valor">
                  <input
                    id="lq-valor"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder={`Ej: ${fmt(Math.round(equipo.horometro) + 8)}`}
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                  />
                  <span className="mono">{u}</span>
                </div>
                {menor && (
                  <Callout tipo="warn" icon="alert">
                    Es <b>menor</b> que la última lectura registrada ({fmt(equipo.horometro)} {u}). Revisa que esté bien escrita;
                    si es correcta, envíala igual y Planificación la revisará.
                  </Callout>
                )}

                {/* Paso 3: foto */}
                <div className="lq-paso">
                  <span className="lq-num">3</span>
                  <h2>Foto del horómetro</h2>
                </div>
                <p className="muted small lq-ayuda">Que se lean bien todos los números.</p>
                <input
                  ref={camara}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={elegirFoto}
                />
                {foto ? (
                  <div className="lq-foto">
                    <img src={foto.url} alt="Foto del horómetro" />
                    <button type="button" className="btn btn-sm" onClick={() => camara.current.click()}>
                      <Icon name="refresh" size={15} /> Tomar otra
                    </button>
                  </div>
                ) : (
                  <button type="button" className="lq-camara" onClick={() => camara.current.click()}>
                    <Icon name="camera" size={30} />
                    <span>Tomar foto</span>
                  </button>
                )}

                <div className="form-error">{error}</div>
                <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={enviando}>
                  <span>{enviando ? 'Enviando…' : 'Enviar lectura'}</span>
                  <Icon name="send" />
                </button>
              </>
            )}
          </form>
        )}
      </main>
      <footer className="lq-foot mono">Vila's Motor · Iquique</footer>
    </section>
  )
}
