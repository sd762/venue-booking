import { useState } from 'react';
import { Icon } from '../ui/icons';

export function Login({ problem, onSignIn }: { problem: string; onSignIn(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <section className="login-story">
        <span className="logo"><Icon name="calendar" size={26} /></span>
        <div>
          <p className="login-kicker">HOK ROOMS WORKSPACE</p>
          <h1>讓每一場會議，<br />從找到空間開始順利。</h1>
          <p>九間會議室，一眼掌握。空間預約、與會邀請與使用數據，都在同一個地方。</p>
        </div>
        <ul>
          <li><Icon name="check" />即時時段與衝突檢查</li>
          <li><Icon name="people" />通訊錄與 Google 日曆邀請</li>
          <li><Icon name="find" />空間分析與使用率</li>
        </ul>
        <small>僅限公司 Google 帳號使用</small>
      </section>
      <section className="login-form">
        <div>
          <p className="login-kicker">GOOGLE WORKSPACE</p>
          <h2>登入您的工作區</h2>
          <p>使用您的公司 Google 帳號安全登入。系統會檢查網域與權限。</p>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button type="button" disabled={busy} onClick={() => { setBusy(true); void onSignIn().finally(() => setBusy(false)); }}>
            {busy ? '前往 Google…' : '使用公司 Google 帳號登入'}
          </button>
          <a href="./privacy.html">隱私權說明</a>
        </div>
      </section>
    </main>
  );
}
