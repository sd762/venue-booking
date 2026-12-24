import { useState } from 'react';
import { Logo } from '../ui/icons';

export function Login({ problem, onSignIn }: { problem: string; onSignIn(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <section className="login-story">
        <p className="login-brand"><Logo />HOK Rooms</p>
        <div>
          <h1>會議室預約</h1>
          <p>看哪一間現在有空，訂下時段，登記鑰匙在誰手上。</p>
        </div>
      </section>
      <section className="login-form">
        <div>
          <h2>登入</h2>
          <p>僅限公司 Google 帳號使用。</p>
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
