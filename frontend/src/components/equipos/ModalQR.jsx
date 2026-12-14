import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { solicitudesApi, useConsulta } from '../../services'
import { Button, Callout, Modal, useConfirmar, useToast } from '../ui'

/** Página que se imprime: un adhesivo por hoja, con el QR y los datos del equipo */
function imprimirAdhesivo(equipo, svg, url) {
  const v = window.open('', '_blank', 'width=480,height=640')
  if (!v) return false
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  v.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Adhesivo QR ${esc(equipo.codigo)}</title>
<style>
  @page { size: auto; margin: 10mm; }
  body { font-family: Arial, sans-serif; margin: 0; display: flex; justify-content: center; }
  .adh { width: 70mm; border: 2px solid #16181b; border-top: 6px solid #d11a2a; padding: 4mm; text-align: center; }
  .marca { font-weight: 800; letter-spacing: .06em; text-transform: uppercase; font-size: 11pt; }
  .qr svg { width: 58mm; height: 58mm; display: block; margin: 2mm auto; }
  .cod { font: 700 20pt monospace; background: #16181b; color: #fff; display: inline-block; padding: 1mm 3mm; }
  .nom { font-size: 9pt; margin-top: 2mm; }
  .pat { font: 9pt monospace; color: #444; }
  .ins { font-size: 9pt; font-weight: 700; margin-top: 2mm; border-top: 1px solid #ccc; padding-top: 2mm; }
  .url { font: 6pt monospace; color: #777; word-break: break-all; margin-top: 1mm; }
</style></head><body><div class="adh">
  <div class="marca">Vila's Motor</div>
  <div class="qr">${svg}</div>
  <div class="cod">${esc(equipo.codigo)}</div>
  <div class="nom">${esc(equipo.nombre)}</div>
  <div class="pat">Patente: ${esc(equipo.patente || '—')}</div>
  <div class="ins">Escanea para registrar el horómetro</div>
  <div class="url">${esc(url)}</div>
</div><script>window.onload = () => { window.print() }</script></body></html>`)
  v.document.close()
  return true
}

/**
 * Adhesivo QR del equipo: el operador lo escanea para enviar la lectura sin iniciar sesión.
 * El QR lleva un token aleatorio (no el código del equipo); se puede regenerar si el adhesivo se pierde.
 * Verlo e imprimirlo: verQR (incluye a la asistente). Generar uno nuevo: solo quien administra equipos (crudEquipos).
 */
export function ModalQR({ equipo, onClose }) {
  const toast = useToast()
  const confirmar = useConfirmar()
  const { puede } = useAuth()
  const regenera = puede('crudEquipos')
  const { datos } = useConsulta(() => solicitudesApi.getTokenQR(equipo.id), [equipo.id])
  const [svg, setSvg] = useState('')
  const url = datos ? solicitudesApi.urlLecturaQR(datos.token) : ''

  useEffect(() => {
    if (!url) return
    let vigente = true
    QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then((s) => vigente && setSvg(s))
    return () => { vigente = false }
  }, [url])

  async function regenerar() {
    const ok = await confirmar({
      titulo: 'Generar QR nuevo',
      mensaje: `El adhesivo actual de ${equipo.codigo} dejará de funcionar y habrá que pegar uno nuevo. ¿Continuar?`,
      confirmar: 'Generar nuevo',
      peligro: true,
    })
    if (!ok) return
    await solicitudesApi.regenerarQR(equipo.id)
    toast('QR nuevo generado. Imprime y reemplaza el adhesivo.')
  }

  function copiar() {
    navigator.clipboard?.writeText(url).then(() => toast('Enlace copiado'))
  }

  return (
    <Modal
      titulo="Adhesivo QR"
      onClose={onClose}
      footer={
        <>
          {regenera && <Button variant="ghost" icon="refresh" onClick={regenerar} disabled={!datos}>Generar QR nuevo</Button>}
          <Button onClick={onClose}>Cerrar</Button>
          <Button
            variant="primary"
            icon="printer"
            disabled={!svg}
            onClick={() => imprimirAdhesivo(equipo, svg, url) || toast('El navegador bloqueó la ventana de impresión', 'err')}
          >
            Imprimir adhesivo
          </Button>
        </>
      }
    >
      <p className="muted" style={{ marginTop: 14 }}>
        Pégalo junto al horómetro de <b>{equipo.codigo}</b>. Al escanearlo, el operador abre el formulario con los datos de la
        máquina, se identifica con su RUT y envía la lectura con una foto. Queda pendiente hasta que Planificación la revise.
      </p>
      <div className="qr-vista">
        {svg ? <div className="qr-img" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="qr-img" />}
        <div>
          <span className="code">{equipo.codigo}</span>
          <div style={{ marginTop: 8 }}><b>{equipo.nombre}</b></div>
          <div className="mono small muted">PATENTE {equipo.patente || '—'}</div>
          <div className="mono small qr-url">{url}</div>
          <Button size="sm" icon="link" iconSize={15} onClick={copiar} disabled={!url}>Copiar enlace</Button>
        </div>
      </div>
      <Callout tipo="info" icon="alert">
        {regenera
          ? <>Si el adhesivo se pierde o se daña, usa <b>Generar QR nuevo</b>: el anterior deja de funcionar.</>
          : <>Si el adhesivo se pierde o se daña, pide a la Encargada de Planificación que genere uno nuevo (el anterior deja de funcionar).</>}
      </Callout>
    </Modal>
  )
}
