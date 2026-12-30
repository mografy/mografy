// Hand-off to a web page: the film playing in a small browser, its file to download and the two lines to paste.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import type { DeliveryResult } from '@mografy/core';
import { apiPath } from './api.js';
import type { Session } from './session.js';
import { useT } from './i18n.js';

const sizeText = (bytes: number) => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

function CopyButton({ text }: { text: string }) {
  const t = useT(), [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); };
  return <button type="button" className="dv-copy" onClick={copy}>{copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}{copied ? t.copied : t.copy}</button>;
}

export function DeliverDialog({ session, version, projectDir, onClose }: { session: Pick<Session, 'deliver'>; version: string; projectDir: string | undefined; onClose(): void }) {
  const t = useT(), dialog = useRef<HTMLDialogElement>(null);
  const [made, setMade] = useState<DeliveryResult | null>(null), [error, setError] = useState('');
  const deliver = useRef(session.deliver); deliver.current = session.deliver;
  const request = useRef(0);
  // Made again when the film changes while the dialog is open, so the file is never an older version.
  const prepare = useCallback(() => {
    const mine = ++request.current;
    setMade(null); setError('');
    deliver.current().then(result => { if (mine === request.current) setMade(result); }, e => { if (mine === request.current) setError(e instanceof Error ? e.message : String(e)); });
  }, []);
  // Closed before it leaves the page, so the focus goes back to the button that opened it.
  useLayoutEffect(() => { const box = dialog.current; box?.showModal(); return () => { request.current++; box?.close(); }; }, []);
  useEffect(prepare, [prepare, version, projectDir]);
  const url = (file: string) => apiPath(`files/${made!.path}/${file}`);
  return <dialog ref={dialog} className="export-dialog dv-dialog" aria-labelledby="deliver-title" onCancel={e => { e.preventDefault(); onClose(); }}
    onClick={e => { if (e.target !== e.currentTarget) return; const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose(); }}>
    <header className="export-header"><h2 id="deliver-title">{t.dvHeading}</h2><button type="button" className="icon-button" aria-label={t.close} title={t.close} onClick={onClose}><XIcon size={19} /></button></header>
    <div className="dv-body">
      {/* Only to look at: a click or Tab into the page would take Escape away from the dialog. */}
      <figure className="dv-page">
        <div className="dv-bar" aria-hidden="true"><i /><i /><i /><span>{made ? made.files.page : ''}</span></div>
        <div className="dv-view">{made ? <iframe title={t.dvPreview} tabIndex={-1} src={url(made.files.page)} /> : <p role="status">{error ? '' : t.dvPreparing}</p>}</div>
      </figure>
      <div className="dv-steps">
        {error ? <div className="dv-error" role="alert"><p>{error}</p><button type="button" onClick={prepare}>{t.dvRetry}</button></div> : <>
          <section><h3><b>1</b>{t.dvStep1}</h3><p>{made ? t.dvStep1Note(made.files.script) : t.dvPreparing}</p>
            {made ? <a className="export-primary dv-download" href={`${url(made.files.script)}?download`} download={made.files.script}><DownloadSimpleIcon size={16} />{t.dvDownload(sizeText(made.size))}</a> : null}</section>
          <section><h3><b>2</b>{t.dvStep2}</h3><p>{t.dvStep2Note}</p>
            {made ? <div className="dv-code"><pre><code>{made.code}</code></pre><CopyButton text={made.code} /></div> : null}</section>
          {made?.notes.length ? <ul className="dv-notes">{made.notes.map(note => <li key={note}>{t.dvNotes[note]}</li>)}</ul> : null}
          {made ? <section className="dv-folder"><h3>{t.dvNoPage}</h3><p>{t.dvNoPageNote}</p><code>{made.path}</code>
            <a href={url(made.files.page)} target="_blank" rel="noreferrer"><ArrowSquareOutIcon size={14} />{t.dvOpenPage}</a></section> : null}
        </>}
      </div>
    </div>
  </dialog>;
}
