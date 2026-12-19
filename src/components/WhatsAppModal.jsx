import { useEffect, useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import { useToast } from './Toast.jsx';
import { buildWhatsAppSummary, copyText, whatsappShareLink } from '../lib/whatsapp.js';

export default function WhatsAppModal({ open, group, onClose }) {
  const toast = useToast();
  const [copyState, setCopyState] = useState('idle');
  const text = useMemo(() => (group ? buildWhatsAppSummary(group) : ''), [group]);

  useEffect(() => {
    if (open) setCopyState('idle');
  }, [open]);

  async function handleCopy() {
    const ok = await copyText(text);
    if (ok) {
      setCopyState('copied');
      toast('Summary copied — paste it into WhatsApp.');
      setTimeout(() => setCopyState('idle'), 2500);
    } else {
      toast('Could not copy automatically. Select the text and copy manually.', 'error');
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="WhatsApp summary"
      subtitle="Copy the text or open WhatsApp with the message pre-filled."
      footer={
        <div className="modal-foot-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" onClick={handleCopy}>
            {copyState === 'copied' ? 'Copied ✓' : 'Copy summary'}
          </button>
        </div>
      }
    >
      <textarea className="wa-text" readOnly value={text} rows={14} aria-label="WhatsApp expense summary" onFocus={(e) => e.target.select()} />
      <a className="btn btn-whatsapp btn-block wa-share-link" href={whatsappShareLink(text)} target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zm0 2a7 7 0 1 1-3.6.98l.4-.1 3.2-.84-.84 3.2-.1.4A7 7 0 0 1 12 5z"
            fill="currentColor"
          />
        </svg>
        Open in WhatsApp
      </a>
    </Modal>
  );
}
