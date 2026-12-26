import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/design-system.css';

class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div
          dir="rtl"
          style={{
            padding: 28,
            color: '#F5F2EB',
            background: '#090B0E',
            minHeight: '100vh',
            fontFamily: 'Cairo, sans-serif',
          }}
        >
          <h2 style={{ color: '#D4AF37', marginBottom: 12 }}>حدث خطأ مؤقت في الواجهة</h2>
          <pre
            dir="ltr"
            style={{
              whiteSpace: 'pre-wrap',
              background: '#171D26',
              padding: 14,
              borderRadius: 10,
              fontSize: 13,
              color: '#F87171',
            }}
          >
            {String(this.state.error?.stack || this.state.error?.message || this.state.error)}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 16,
              padding: '10px 22px',
              borderRadius: 999,
              border: 'none',
              background: '#D4AF37',
              color: '#090B0E',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            إعادة تحميل الصفحة
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>
);
