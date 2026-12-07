// ==========================================
// กล่องโต้ตอบมาตรฐาน
// ==========================================
import React from 'react';
import { X } from 'lucide-react';

export function Modal({ open, onClose, title, icon, maxWidth = 400, children, zIndex = 10000 }) {
  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.35)',
        zIndex,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--panel-bg)',
          border: '1px solid var(--panel-border)',
          borderRadius: 'var(--rad-lg)',
          padding: '24px',
          width: '90%',
          maxWidth: `${maxWidth}px`,
          maxHeight: '85vh',
          overflowY: 'auto',
          boxShadow: 'var(--shadow-xl)',
        }}
      >
        {title && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '20px',
            }}
          >
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
              {icon} {title}
            </h3>
            <button
              onClick={onClose}
              // ปุ่มไม่มีพื้นก็ยังต้องมีรัศมี ไม่งั้นวงโฟกัสตอนกด Tab
              // จะเป็นกรอบสี่เหลี่ยมมุมคมรอบไอคอน
              style={{
                background: 'none', border: 'none', color: 'var(--text-secondary)',
                cursor: 'pointer', borderRadius: 'var(--rad-sm)', padding: 2,
              }}
            >
              <X size={20} />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, style }) {
  return (
    <div className="form-group" style={{ marginBottom: '16px', ...style }}>
      <span className="form-label" style={{ fontSize: '0.85rem' }}>
        {label}
      </span>
      {children}
    </div>
  );
}

export default Modal;
