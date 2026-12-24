import { useId, useState } from 'react';
import { MAX_ATTENDEES, parseEmails } from '../data/attendees';
import { ContactPicker } from './ContactPicker';
import { useApp } from './context';

/** 邀請與會人員：輸入姓名挑選同仁，或直接輸入、貼上信箱 */
export function AttendeeField({ value, onChange }: { value: string[]; onChange(emails: string[]): void }) {
  const { me, people } = useApp();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [active, setActive] = useState(0);
  const [picking, setPicking] = useState(false);
  const id = useId();
  const query = text.trim().toLowerCase();
  const matches = query
    ? people.filter((p) => p.email !== me.email && !value.includes(p.email)
      && `${p.full_name} ${p.email}`.toLowerCase().includes(query)).slice(0, 6)
    : [];
  const nameOf = (email: string) => people.find((p) => p.email === email)?.full_name || email;

  function add(emails: string[], rest = '') {
    const next = [...new Set([...value, ...emails.filter((e) => e !== me.email)])];
    if (next.length > MAX_ATTENDEES) { setProblem(`最多邀請 ${MAX_ATTENDEES} 位。`); return; }
    onChange(next);
    setText(rest);
    setProblem(rest ? `「${rest}」不是完整的信箱，也找不到這位同仁。` : '');
    setActive(0);
  }
  const commit = () => {
    if (!query) return;
    const parsed = parseEmails(text);
    add(parsed.emails, parsed.rest);
  };

  return (
    <div className="wide field">
      <div className="field-head"><label htmlFor={id}>邀請與會人員（選填）</label><button type="button" className="link" onClick={() => setPicking(true)}>從通訊錄選擇</button></div>
      <div className="picker">
        {value.map((email) => (
          <span key={email} className="person" title={email}>{nameOf(email)}
            <button type="button" aria-label={`移除 ${nameOf(email)}`} onClick={() => onChange(value.filter((e) => e !== email))}>✕</button>
          </span>
        ))}
        <input id={id} value={text} autoComplete="off" role="combobox" aria-expanded={matches.length > 0} aria-controls={`${id}-list`}
          aria-activedescendant={matches[active] ? `${id}-${active}` : undefined}
          placeholder={value.length ? '' : '輸入姓名或信箱，按 Enter 加入'}
          onChange={(e) => { setText(e.target.value); setProblem(''); setActive(0); }}
          onBlur={commit}
          onPaste={(e) => {
            const parsed = parseEmails(e.clipboardData.getData('text'));
            if (parsed.emails.length) { e.preventDefault(); add(parsed.emails, parsed.rest); }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' && matches.length) { e.preventDefault(); setActive((active + 1) % matches.length); }
            else if (e.key === 'ArrowUp' && matches.length) { e.preventDefault(); setActive((active + matches.length - 1) % matches.length); }
            else if (query && ['Enter', ',', ';'].includes(e.key)) {
              e.preventDefault();
              if (matches[active] && !parseEmails(text).emails.length) add([matches[active].email]); else commit();
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }} />
        {matches.length > 0 && (
          <ul id={`${id}-list`} role="listbox">
            {matches.map((p, i) => (
              <li key={p.email} id={`${id}-${i}`} role="option" aria-selected={i === active}
                onPointerDown={(e) => { e.preventDefault(); add([p.email]); }}>
                <b>{p.full_name}</b><span>{p.email}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {picking && <ContactPicker value={value} onDone={onChange} onClose={() => setPicking(false)} />}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}
