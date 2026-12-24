import React, { useState } from 'react';
import { X, ShieldCheck, Lock, Unlock } from 'lucide-react';

export function ParentalControlModal({ t, kidsLockEnabled, onClose, onToggleLock }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(pin)) {
      setError(t.pinInvalid);
      return;
    }
    setBusy(true);
    try {
      const ok = await onToggleLock(pin);
      if (!ok) {
        setError(t.pinWrong);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err?.message || t.pinWrong);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.pinModalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-card">
        <div className="dialog-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ShieldCheck size={24} style={{ color: 'var(--emerald-bright)' }} />
            <div>
              <h2 className="dialog-title">{t.pinModalTitle}</h2>
              <p className="dialog-sub">{t.pinModalSub}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon-only"
            style={{ width: 34, height: 34 }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="parental-pin-input" className="form-label">
              {kidsLockEnabled ? t.pinEnterUnlock : t.pinEnterNew}
            </label>
            <input
              id="parental-pin-input"
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              autoFocus
              className="form-input pin-input"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              required
            />
          </div>

          {error && <div className="error-text">{error}</div>}

          <button
            type="submit"
            id="btn-confirm-parental-pin"
            className={`btn ${kidsLockEnabled ? 'btn-primary' : 'btn-emerald'}`}
            style={{ width: '100%', height: 46 }}
            disabled={busy}
          >
            {kidsLockEnabled ? <Unlock size={17} /> : <Lock size={17} />}
            <span>{kidsLockEnabled ? t.pinUnlockBtn : t.pinActivateBtn}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
