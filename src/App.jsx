import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTweaks, TweaksPanel, TweakSection, TweakRadio, TweakSlider, TweakToggle } from './TweaksPanel';

const TWEAK_DEFAULTS = {
  wheelStyle: 'wheel',
  weightMode: 'size',
  showProbabilities: true,
  spinSeconds: 6,
  highlightWinner: true,
  segmentTone: 'mono',
};

// Build the array of segments drawn on the wheel.
// 'size'  → one segment per entry, sized proportional to ticket count
// 'split' → one equal-sized segment per ticket, round-robin spread
function computeSegments(entries, weightMode) {
  const total = entries.reduce((s, e) => s + e.amount, 0);
  if (total <= 0) return { segments: [], total: 0 };
  if (weightMode === 'split') {
    const arc = 360 / total;
    const max = entries.reduce((m, e) => Math.max(m, e.amount), 0);
    const order = [];
    for (let t = 0; t < max; t += 1) {
      entries.forEach((e, sourceIdx) => {
        if (t < e.amount) order.push({ e, sourceIdx, t });
      });
    }
    const segments = order.map(({ e, sourceIdx, t }, i) => {
      const a0 = i * arc;
      return { key: e.id + ':' + t, name: e.name, amount: e.amount, sourceIdx, ticket: t + 1, a0, a1: a0 + arc, mid: a0 + arc / 2 };
    });
    return { segments, total };
  }
  let a = 0;
  const segments = entries.map((e, sourceIdx) => {
    const arc = (e.amount / total) * 360;
    const seg = { key: e.id, name: e.name, amount: e.amount, sourceIdx, ticket: null, a0: a, a1: a + arc, mid: a + arc / 2 };
    a += arc;
    return seg;
  });
  return { segments, total };
}

// ── Utilities ─────────────────────────────────────────────────────────────────

const uid = () => Math.random().toString(36).slice(2, 9);

function weightedPick(entries) {
  const total = entries.reduce((s, e) => s + e.amount, 0);
  if (total <= 0) return -1;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const r = (buf[0] / 0xffffffff) * total;
  let acc = 0;
  for (let i = 0; i < entries.length; i += 1) {
    acc += entries[i].amount;
    if (r < acc) return i;
  }
  return entries.length - 1;
}

function parseBulk(text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.match(/^\[?\s*(.+?)\s*\]?\s*[\s,;\t]\s*\[?\s*(\d+)\s*\]?$/);
    if (!m) {
      const parts = line.split(/[\s,;\t]+/).filter(Boolean);
      if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
        const n = parts.pop();
        m = [null, parts.join(' ').replace(/[\[\]]/g, '').trim(), n];
      }
    }
    if (m) {
      const name = m[1].replace(/[\[\]]/g, '').trim();
      const amount = parseInt(m[2], 10);
      if (name && amount > 0) out.push({ id: uid(), name, amount });
    }
  }
  return out;
}

// ── Header ────────────────────────────────────────────────────────────────────

function Header({ totalEntries, totalTickets }) {
  return (
    <header className="op-header">
      <div className="op-header-inner">
        <div className="op-brand">
          <span className="op-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14">
              <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.25" />
              <circle cx="12" cy="12" r="1.5" fill="currentColor" />
              <line x1="12" y1="2" x2="12" y2="6" stroke="currentColor" strokeWidth="1.25" />
            </svg>
          </span>
          <span className="op-brand-name">Openroulette</span>
          <span className="op-brand-ver">v0.1 · MVP</span>
        </div>
        <nav className="op-nav">
          <button className="op-pill" type="button">Roulette</button>
          <button className="op-pill op-pill-muted" type="button" disabled>Slot</button>
          <button className="op-pill op-pill-muted" type="button" disabled>Bracket</button>
          <button className="op-pill op-pill-muted" type="button" disabled>History</button>
        </nav>
        <div className="op-meta">
          <span className="op-meta-pair"><i>Entries</i><b>{totalEntries}</b></span>
          <span className="op-meta-pair"><i>Tickets</i><b>{totalTickets}</b></span>
        </div>
      </div>
    </header>
  );
}

// ── Entry panel ───────────────────────────────────────────────────────────────

function EntryPanel({ entries, setEntries, spinning, winner, showProbabilities }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('1');
  const [bulk, setBulk] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const nameRef = useRef(null);

  const total = entries.reduce((s, e) => s + e.amount, 0);

  const addEntry = (e) => {
    if (e) e.preventDefault();
    const n = name.trim();
    const a = parseInt(amount, 10);
    if (!n || !a || a <= 0) return;
    setEntries((cur) => [...cur, { id: uid(), name: n, amount: a }]);
    setName('');
    setAmount('1');
    nameRef.current?.focus();
  };

  const remove = (id) => setEntries((cur) => cur.filter((x) => x.id !== id));

  const updateAmount = (id, v) => {
    const n = Math.max(1, parseInt(v, 10) || 1);
    setEntries((cur) => cur.map((x) => (x.id === id ? { ...x, amount: n } : x)));
  };

  const applyBulk = () => {
    const parsed = parseBulk(bulk);
    if (parsed.length) {
      setEntries((cur) => [...cur, ...parsed]);
      setBulk('');
      setBulkOpen(false);
    }
  };

  const clearAll = () => setEntries([]);

  return (
    <section className="op-panel op-entry-panel" aria-label="Entries">
      <div className="op-panel-hd">
        <div className="op-panel-hd-l">
          <span className="op-panel-eyebrow">01 / Pool</span>
          <h2 className="op-panel-title">Entries</h2>
        </div>
        <div className="op-panel-hd-r">
          <button type="button" className="op-ghost-btn" onClick={() => setBulkOpen((v) => !v)}>
            {bulkOpen ? 'Single' : 'Bulk paste'}
          </button>
          <button type="button" className="op-ghost-btn op-ghost-btn-muted"
                  onClick={clearAll} disabled={!entries.length || spinning}>
            Clear
          </button>
        </div>
      </div>

      {bulkOpen ? (
        <div className="op-bulk">
          <textarea
            className="op-bulk-ta"
            placeholder={`[Alvaro] [5]\n[Alex]   [7]\n[Random] [8]`}
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            rows={6}
          />
          <div className="op-bulk-actions">
            <span className="op-bulk-hint">One entry per line · supports [name] [amount] or "name amount"</span>
            <button type="button" className="op-btn-primary" onClick={applyBulk}>
              Import {parseBulk(bulk).length > 0 ? `(${parseBulk(bulk).length})` : ''}
            </button>
          </div>
        </div>
      ) : (
        <form className="op-add-form" onSubmit={addEntry}>
          <div className="op-field op-field-name">
            <label className="op-field-lbl">Entry</label>
            <input
              ref={nameRef}
              className="op-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name, prize, option…"
              disabled={spinning}
            />
          </div>
          <div className="op-field op-field-amount">
            <label className="op-field-lbl">Tickets</label>
            <input
              className="op-input op-input-num"
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={spinning}
            />
          </div>
          <button type="submit" className="op-btn-primary" disabled={spinning || !name.trim()}>
            Add
          </button>
        </form>
      )}

      <ul className="op-entries">
        {entries.length === 0 && (
          <li className="op-empty">
            <span className="op-empty-dot" />
            <span>No entries yet. Add an item — a name, a prize, anything — and how many tickets it gets.</span>
          </li>
        )}
        {entries.map((e, i) => {
          const pct = total ? (e.amount / total) * 100 : 0;
          const isWinner = winner && winner.id === e.id;
          return (
            <li key={e.id} className={'op-entry' + (isWinner ? ' is-winner' : '')}>
              <span className="op-entry-idx">{String(i + 1).padStart(2, '0')}</span>
              <span className="op-entry-name">{e.name}</span>
              {showProbabilities && (
                <span className="op-entry-prob">
                  <span className="op-entry-prob-bar">
                    <i style={{ width: `${pct}%` }} />
                  </span>
                  <span className="op-entry-prob-val">{pct.toFixed(1)}%</span>
                </span>
              )}
              <span className="op-entry-amount">
                <button type="button" className="op-tiny" disabled={spinning}
                        onClick={() => updateAmount(e.id, e.amount - 1)} aria-label="decrease">−</button>
                <input
                  className="op-amount-input"
                  type="number"
                  min="1"
                  value={e.amount}
                  onChange={(ev) => updateAmount(e.id, ev.target.value)}
                  disabled={spinning}
                />
                <button type="button" className="op-tiny" disabled={spinning}
                        onClick={() => updateAmount(e.id, e.amount + 1)} aria-label="increase">+</button>
              </span>
              <button type="button" className="op-entry-x"
                      onClick={() => remove(e.id)} disabled={spinning}
                      aria-label={`Remove ${e.name}`}>
                <svg viewBox="0 0 12 12" width="10" height="10">
                  <path d="M2 2 L10 10 M10 2 L2 10" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ── Wheel ─────────────────────────────────────────────────────────────────────

const WHEEL_SIZE = 460;
const WHEEL_R = WHEEL_SIZE / 2 - 10;

function polar(cx, cy, r, a) {
  const rad = (a - 90) * (Math.PI / 180);
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function segmentPath(cx, cy, r, a0, a1) {
  if (a1 - a0 >= 359.999) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.001} ${cy - r} Z`;
  }
  const p0 = polar(cx, cy, r, a0);
  const p1 = polar(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${p0.x} ${p0.y} A ${r} ${r} 0 ${large} 1 ${p1.x} ${p1.y} Z`;
}

function Wheel({ segments, rotation, spinning, segmentTone, winnerSegIdx, highlightWinner }) {
  const fillFor = (seg) => {
    if (segmentTone === 'blueprint') {
      const tints = ['#fdfdfd', '#f2f2f4', '#e9e9eb', '#dedee0'];
      return tints[seg.sourceIdx % tints.length];
    }
    const tints = ['#0f1012', '#1c1d20', '#2a2b2e', '#16171a'];
    return tints[seg.sourceIdx % tints.length];
  };

  const textColorFor = () => (segmentTone === 'blueprint' ? '#0f1012' : '#f2f2f4');

  const cx = WHEEL_SIZE / 2;
  const cy = WHEEL_SIZE / 2;

  return (
    <div className="op-wheel-stage">
      <div className="op-wheel-frame">
        <svg className="op-wheel-pointer" viewBox="0 0 28 22" width="28" height="22" aria-hidden="true">
          <path d="M14 22 L0 0 L28 0 Z" fill="#0f1012" />
          <path d="M14 22 L0 0 L28 0 Z" fill="none" stroke="#0f1012" strokeWidth="0.5" />
        </svg>

        <svg className="op-wheel-ticks" viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
             width={WHEEL_SIZE} height={WHEEL_SIZE} aria-hidden="true">
          {Array.from({ length: 60 }, (_, i) => {
            const a = (i * 6 - 90) * (Math.PI / 180);
            const r1 = WHEEL_R + 4;
            const r2 = WHEEL_R + (i % 5 === 0 ? 10 : 7);
            return (
              <line key={i}
                    x1={cx + r1 * Math.cos(a)} y1={cy + r1 * Math.sin(a)}
                    x2={cx + r2 * Math.cos(a)} y2={cy + r2 * Math.sin(a)}
                    stroke="#0f1012"
                    strokeWidth={i % 5 === 0 ? 0.8 : 0.4}
                    opacity={i % 5 === 0 ? 0.6 : 0.3} />
            );
          })}
        </svg>

        <svg
          className="op-wheel"
          viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
          width={WHEEL_SIZE}
          height={WHEEL_SIZE}
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning
              ? `transform ${spinning}s cubic-bezier(0.16, 0.84, 0.21, 1)`
              : 'none',
          }}
        >
          <defs>
            <clipPath id="wheelClip">
              <circle cx={cx} cy={cy} r={WHEEL_R} />
            </clipPath>
          </defs>

          {segments.length === 0 && (
            <>
              <circle cx={cx} cy={cy} r={WHEEL_R} fill="#f2f2f4" stroke="#0f1012" strokeWidth="0.5" />
              <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle"
                    fontSize="13" fill="#8f8f8f" style={{ letterSpacing: '-0.02em' }}>
                Empty pool
              </text>
            </>
          )}

          <g clipPath="url(#wheelClip)">
            {segments.map((seg, i) => {
              const isWinner = highlightWinner && winnerSegIdx === i;
              return (
                <path
                  key={seg.key}
                  d={segmentPath(cx, cy, WHEEL_R, seg.a0, seg.a1)}
                  fill={isWinner ? '#0071e3' : fillFor(seg)}
                  stroke="#0f1012"
                  strokeOpacity={segmentTone === 'blueprint' ? 0.18 : 0}
                  strokeWidth="0.5"
                />
              );
            })}
          </g>

          {segments.length > 1 && segments.map((seg, i) => {
            const prev = segments[(i - 1 + segments.length) % segments.length];
            if (prev.sourceIdx === seg.sourceIdx) return null;
            const p = polar(cx, cy, WHEEL_R, seg.a0);
            return (
              <line key={'sp-' + seg.key}
                    x1={cx} y1={cy} x2={p.x} y2={p.y}
                    stroke="#0f1012"
                    strokeOpacity={segmentTone === 'blueprint' ? 0.18 : 0.35}
                    strokeWidth="0.5" />
            );
          })}

          <circle cx={cx} cy={cy} r={WHEEL_R} fill="none" stroke="#0f1012" strokeWidth="1" />
          <circle cx={cx} cy={cy} r={WHEEL_R - 6} fill="none" stroke="#0f1012" strokeOpacity="0.18" strokeWidth="0.5" />

          {segments.map((b, i) => {
            const arc = b.a1 - b.a0;
            if (arc < 6) return null;
            const mid = b.a0 + arc / 2;
            const labelR = WHEEL_R * 0.62;
            const p = polar(cx, cy, labelR, mid);
            const tx = textColorFor();
            const maxChars = Math.max(3, Math.floor(arc / 3.2));
            const display = b.name.length > maxChars ? b.name.slice(0, maxChars - 1) + '…' : b.name;
            return (
              <g key={'lbl-' + i + ':' + b.sourceIdx}
                 transform={`translate(${p.x} ${p.y}) rotate(${mid})`}>
                <text textAnchor="middle" dominantBaseline="middle" fill={tx}
                      fontSize={arc < 12 ? 9 : arc < 22 ? 11 : 13}
                      fontWeight="400"
                      style={{ letterSpacing: '-0.02em' }}>
                  {display}
                </text>
                {arc >= 18 && (
                  <text textAnchor="middle" dominantBaseline="middle" y="14"
                        fill={tx} fontSize="9" opacity="0.55"
                        style={{ letterSpacing: '0.04em', fontVariantNumeric: 'tabular-nums' }}>
                    ×{b.amount}
                  </text>
                )}
              </g>
            );
          })}

          <circle cx={cx} cy={cy} r="22" fill="#f2f2f4" stroke="#0f1012" strokeWidth="0.75" />
          <circle cx={cx} cy={cy} r="3" fill="#0f1012" />
        </svg>

        <div className="op-wheel-guides" aria-hidden="true">
          <span className="op-guide op-guide-h" />
          <span className="op-guide op-guide-v" />
        </div>
      </div>
    </div>
  );
}

// ── Slot reel ─────────────────────────────────────────────────────────────────

function SlotReel({ entries, spinning, finalIdx, spinSeconds }) {
  const stream = useMemo(() => {
    const out = [];
    entries.forEach((e, idx) => {
      for (let i = 0; i < e.amount; i += 1) out.push({ ...e, srcIdx: idx, key: e.id + ':' + i });
    });
    return out;
  }, [entries]);

  const REPEATS = 8;
  const ITEM_H = 56;
  const VISIBLE = 5;
  const stageH = ITEM_H * VISIBLE;

  const targetOffset = useMemo(() => {
    if (finalIdx == null || !stream.length) return 0;
    const lastRepStart = (REPEATS - 1) * stream.length;
    let chosenInStream = stream.findIndex((s) => s.srcIdx === finalIdx);
    if (chosenInStream < 0) chosenInStream = 0;
    const absoluteIdx = lastRepStart + chosenInStream;
    return absoluteIdx * ITEM_H - ((VISIBLE - 1) / 2) * ITEM_H;
  }, [stream, finalIdx]);

  const reelStyle = spinning
    ? { transform: `translateY(-${targetOffset}px)`, transition: `transform ${spinSeconds}s cubic-bezier(0.16, 0.84, 0.21, 1)` }
    : finalIdx != null
    ? { transform: `translateY(-${targetOffset}px)`, transition: 'none' }
    : { transform: 'translateY(0)', transition: 'none' };

  return (
    <div className="op-slot-stage">
      <div className="op-slot-frame" style={{ height: stageH }}>
        <div className="op-slot-window-line op-slot-line-top" />
        <div className="op-slot-window-line op-slot-line-bot" />
        <div className="op-slot-pointer op-slot-pointer-l" />
        <div className="op-slot-pointer op-slot-pointer-r" />
        <div className="op-slot-reel" style={reelStyle}>
          {Array.from({ length: REPEATS }, (_, r) =>
            stream.map((s, i) => (
              <div key={'r' + r + ':' + s.key + ':' + i} className="op-slot-item">
                <span className="op-slot-item-name">{s.name}</span>
                <span className="op-slot-item-tag">ticket {(i + 1).toString().padStart(3, '0')}</span>
              </div>
            )),
          ).flat()}
        </div>
        <div className="op-slot-fade op-slot-fade-top" />
        <div className="op-slot-fade op-slot-fade-bot" />
      </div>
      {stream.length === 0 && (
        <div className="op-slot-empty">Add entries to populate the reel.</div>
      )}
    </div>
  );
}

// ── In-app settings bar ───────────────────────────────────────────────────────

function Seg({ label, value, options, onChange, disabled }) {
  return (
    <div className="op-set" data-disabled={disabled ? '1' : '0'}>
      <span className="op-set-lbl">{label}</span>
      <div className="op-set-seg" role="radiogroup">
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={value === o.v}
            className={'op-set-btn' + (value === o.v ? ' is-on' : '')}
            disabled={disabled}
            onClick={() => onChange(o.v)}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

function TogglePill({ label, value, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      className={'op-set-toggle' + (value ? ' is-on' : '')}
      onClick={() => onChange(!value)}
    >
      <span className="op-set-toggle-dot" />
      <span className="op-set-toggle-lbl">{label}</span>
    </button>
  );
}

function SettingsBar({ tweaks, setTweak }) {
  return (
    <div className="op-settings" role="region" aria-label="Roulette settings">
      <Seg
        label="Style"
        value={tweaks.wheelStyle}
        options={[{ v: 'wheel', l: 'Wheel' }, { v: 'slot', l: 'Slot' }]}
        onChange={(v) => setTweak('wheelStyle', v)}
      />
      <Seg
        label="Tickets"
        value={tweaks.weightMode}
        options={[{ v: 'size', l: 'Weighted size' }, { v: 'split', l: 'Split slices' }]}
        onChange={(v) => setTweak('weightMode', v)}
      />
      <Seg
        label="Tone"
        value={tweaks.segmentTone}
        options={[{ v: 'mono', l: 'Mono' }, { v: 'blueprint', l: 'Print' }]}
        onChange={(v) => setTweak('segmentTone', v)}
        disabled={tweaks.wheelStyle !== 'wheel'}
      />
      <div className="op-set">
        <span className="op-set-lbl">Spin · {tweaks.spinSeconds}s</span>
        <input
          type="range"
          className="op-set-range"
          min={2}
          max={12}
          step={1}
          value={tweaks.spinSeconds}
          onChange={(e) => setTweak('spinSeconds', Number(e.target.value))}
        />
      </div>
      <div className="op-set-toggles">
        <TogglePill label="Probabilities" value={tweaks.showProbabilities} onChange={(v) => setTweak('showProbabilities', v)} />
        <TogglePill label="Highlight winner" value={tweaks.highlightWinner} onChange={(v) => setTweak('highlightWinner', v)} />
      </div>
    </div>
  );
}

// ── Stage column ──────────────────────────────────────────────────────────────

function Stage({ entries, segments, spinning, rotation, winnerIdx, winnerSegIdx, spinSeconds, tweaks, setTweak, onSpin, history }) {
  const total = entries.reduce((s, e) => s + e.amount, 0);
  const canSpin = entries.length > 0 && total > 0 && !spinning;
  const winner = winnerIdx != null ? entries[winnerIdx] : null;

  return (
    <section className="op-panel op-stage-panel">
      <div className="op-panel-hd">
        <div className="op-panel-hd-l">
          <span className="op-panel-eyebrow">02 / Draw</span>
          <h2 className="op-panel-title">Roulette</h2>
        </div>
        <div className="op-panel-hd-r">
          <span className="op-stage-meta">
            <i>Mode</i><b>{tweaks.wheelStyle === 'slot' ? 'Slot reel' : 'Classic wheel'}</b>
          </span>
        </div>
      </div>

      <SettingsBar tweaks={tweaks} setTweak={setTweak} />

      <div className="op-stage">
        {tweaks.wheelStyle === 'slot' ? (
          <SlotReel
            entries={entries}
            spinning={spinning ? spinSeconds : 0}
            spinSeconds={spinSeconds}
            finalIdx={winnerIdx}
          />
        ) : (
          <Wheel
            segments={segments}
            rotation={rotation}
            spinning={spinning ? spinSeconds : 0}
            winnerSegIdx={winnerSegIdx}
            highlightWinner={tweaks.highlightWinner && !spinning}
            segmentTone={tweaks.segmentTone}
          />
        )}
      </div>

      <div className="op-spin-bar">
        <div className="op-spin-info">
          <div className="op-spin-row">
            <span className="op-kicker">Pool size</span>
            <span className="op-kicker-val">
              {entries.length} <i>·</i> {total} <em>tickets</em>
            </span>
          </div>
          <div className="op-spin-row">
            <span className="op-kicker">Last winner</span>
            <span className="op-kicker-val">
              {winner ? winner.name : <em className="op-kicker-empty">—</em>}
            </span>
          </div>
        </div>
        <button type="button" className="op-spin-btn" onClick={onSpin} disabled={!canSpin}>
          <span className="op-spin-btn-l">{spinning ? 'Spinning…' : winner ? 'Spin again' : 'Spin'}</span>
          <span className="op-spin-btn-r" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path d="M6 12 L18 12 M13 7 L18 12 L13 17" fill="none"
                    stroke="currentColor" strokeWidth="1.5"
                    strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      </div>

      {history.length > 0 && (
        <div className="op-history">
          <span className="op-history-lbl">History</span>
          <ul className="op-history-list">
            {history.slice(0, 8).map((h, i) => (
              <li key={h.t + ':' + i} className="op-history-item">
                <span className="op-history-i">{String(history.length - i).padStart(2, '0')}</span>
                <span className="op-history-n">{h.name}</span>
                <span className="op-history-t">{h.time}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ── Winner modal ──────────────────────────────────────────────────────────────

function WinnerModal({ winner, total, onClose, onSpinAgain }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!winner) return null;
  const pct = total ? (winner.amount / total) * 100 : 0;
  return (
    <div className="op-modal-veil" onClick={onClose}>
      <div className="op-modal" onClick={(e) => e.stopPropagation()}>
        <div className="op-modal-hd">
          <span className="op-modal-eyebrow">Draw complete</span>
          <button type="button" className="op-modal-x" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 14 14" width="12" height="12">
              <path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" strokeWidth="1.25" />
            </svg>
          </button>
        </div>
        <div className="op-modal-body">
          <span className="op-modal-pre">The winner is</span>
          <h3 className="op-modal-name">{winner.name}</h3>
          <div className="op-modal-meta">
            <div className="op-modal-meta-cell">
              <span>Tickets held</span><b>{winner.amount}</b>
            </div>
            <div className="op-modal-meta-cell">
              <span>Probability</span><b>{pct.toFixed(2)}%</b>
            </div>
            <div className="op-modal-meta-cell">
              <span>Pool total</span><b>{total}</b>
            </div>
          </div>
        </div>
        <div className="op-modal-actions">
          <button type="button" className="op-ghost-btn" onClick={onClose}>Close</button>
          <button type="button" className="op-btn-primary" onClick={onSpinAgain}>Spin again</button>
        </div>
      </div>
    </div>
  );
}

// ── App ───────────────────────────────────────────────────────────────────────

const DEFAULT_ENTRIES = [];

export default function App() {
  const [tweaks, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const [entries, setEntries] = useState(DEFAULT_ENTRIES);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winnerIdx, setWinnerIdx] = useState(null);
  const [winnerSegIdx, setWinnerSegIdx] = useState(null);
  const [showWinner, setShowWinner] = useState(false);
  const [history, setHistory] = useState([]);
  const spinTimer = useRef(null);

  const { segments, total } = useMemo(
    () => computeSegments(entries, tweaks.weightMode),
    [entries, tweaks.weightMode],
  );
  const winner = winnerIdx != null ? entries[winnerIdx] : null;
  const spinSeconds = Math.max(1, tweaks.spinSeconds);

  const spin = useCallback(() => {
    if (spinning || total <= 0) return;
    const idx = weightedPick(entries);
    if (idx < 0) return;

    const candidates = segments
      .map((s, i) => (s.sourceIdx === idx ? i : -1))
      .filter((i) => i >= 0);
    const landingSegIdx = candidates[Math.floor(Math.random() * candidates.length)];
    const landingSeg = segments[landingSegIdx];

    if (tweaks.wheelStyle === 'wheel') {
      const arc = landingSeg.a1 - landingSeg.a0;
      const jitter = (Math.random() - 0.5) * Math.min(arc * 0.7, 12);
      const targetMid = landingSeg.mid + jitter;
      const TURNS = 6;
      const currentMod = ((rotation % 360) + 360) % 360;
      const desiredMod = ((360 - targetMid) % 360 + 360) % 360;
      let delta = desiredMod - currentMod;
      if (delta < 0) delta += 360;
      setWinnerIdx(null);
      setWinnerSegIdx(null);
      setRotation(rotation + TURNS * 360 + delta);
    } else {
      setWinnerIdx(idx);
      setWinnerSegIdx(landingSegIdx);
    }

    setSpinning(true);
    clearTimeout(spinTimer.current);
    spinTimer.current = setTimeout(() => {
      setSpinning(false);
      setWinnerIdx(idx);
      setWinnerSegIdx(landingSegIdx);
      setHistory((h) => [{
        name: entries[idx].name,
        t: Date.now(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }, ...h]);
      setShowWinner(true);
    }, spinSeconds * 1000 + 80);
  }, [entries, segments, total, rotation, spinning, spinSeconds, tweaks.wheelStyle]);

  useEffect(() => {
    if (!spinning) {
      if (winnerIdx != null && winnerIdx >= entries.length) {
        setWinnerIdx(null);
        setWinnerSegIdx(null);
      }
    }
  }, [entries, spinning, winnerIdx]);

  useEffect(() => {
    if (!spinning) setWinnerSegIdx(null);
  }, [segments, spinning]);

  return (
    <div className="op-app">
      <Header totalEntries={entries.length} totalTickets={total} />
      <main className="op-main">
        <EntryPanel
          entries={entries}
          setEntries={setEntries}
          spinning={spinning}
          winner={!spinning ? winner : null}
          showProbabilities={tweaks.showProbabilities}
        />
        <Stage
          entries={entries}
          segments={segments}
          spinning={spinning}
          rotation={rotation}
          winnerIdx={winnerIdx}
          winnerSegIdx={winnerSegIdx}
          spinSeconds={spinSeconds}
          tweaks={tweaks}
          setTweak={setTweak}
          onSpin={spin}
          history={history}
        />
      </main>
      <footer className="op-footer">
        <span className="op-footer-l">Openroulette · MVP draft</span>
        <span className="op-footer-r">Weighted by ticket count · cryptographic RNG</span>
      </footer>

      {showWinner && winner && (
        <WinnerModal
          winner={winner}
          total={total}
          onClose={() => setShowWinner(false)}
          onSpinAgain={() => { setShowWinner(false); setTimeout(spin, 50); }}
        />
      )}

      <TweaksPanel title="Tweaks">
        <TweakSection label="Mode">
          <TweakRadio
            label="Style"
            value={tweaks.wheelStyle}
            options={[{ value: 'wheel', label: 'Wheel' }, { value: 'slot', label: 'Slot' }]}
            onChange={(v) => setTweak('wheelStyle', v)}
          />
          <TweakRadio
            label="Tickets"
            value={tweaks.weightMode}
            options={[{ value: 'size', label: 'Weight size' }, { value: 'split', label: 'Split slices' }]}
            onChange={(v) => setTweak('weightMode', v)}
          />
          {tweaks.wheelStyle === 'wheel' && (
            <TweakRadio
              label="Tone"
              value={tweaks.segmentTone}
              options={[{ value: 'mono', label: 'Mono' }, { value: 'blueprint', label: 'Print' }]}
              onChange={(v) => setTweak('segmentTone', v)}
            />
          )}
        </TweakSection>
        <TweakSection label="Behavior">
          <TweakSlider label="Spin duration" value={tweaks.spinSeconds} min={2} max={12} step={1} unit="s"
                       onChange={(v) => setTweak('spinSeconds', v)} />
          <TweakToggle label="Show probabilities" value={tweaks.showProbabilities}
                       onChange={(v) => setTweak('showProbabilities', v)} />
          <TweakToggle label="Highlight winner" value={tweaks.highlightWinner}
                       onChange={(v) => setTweak('highlightWinner', v)} />
        </TweakSection>
      </TweaksPanel>
    </div>
  );
}
