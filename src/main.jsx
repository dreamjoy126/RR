import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./style.css";

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error("資源教室管理系統載入錯誤：", error);
  }
  render() {
    if (this.state.error) {
      return (
        <main style={{ maxWidth: 680, margin: "12vh auto", padding: 28, fontFamily: "sans-serif", color: "#29445b", background: "#fff", borderRadius: 18, boxShadow: "0 8px 32px #2342" }}>
          <h1>系統載入時發生問題</h1>
          <p>頁面程式發生錯誤，請重新整理；若問題持續，請將下方錯誤訊息提供給系統管理者。</p>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 14, background: "#f3f6f9", borderRadius: 10 }}>{String(this.state.error?.message || this.state.error)}</pre>
          <button onClick={() => window.location.reload()} style={{ padding: "10px 18px", border: 0, borderRadius: 9, background: "#426f9b", color: "white", cursor: "pointer" }}>重新載入系統</button>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary><App /></AppErrorBoundary>
  </React.StrictMode>
);
