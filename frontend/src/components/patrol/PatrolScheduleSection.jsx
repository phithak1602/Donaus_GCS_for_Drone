// ==========================================
// ตารางเวลาออกลาดตระเวน
// ==========================================
//
// สิ่งที่แผงนี้ต้องทำให้เห็น
// ----------------------
// ผู้ใช้กรอกแค่สามตัว (เริ่ม · จบ · ทุกกี่นาที) แต่สามตัวนี้ตัดสินเรื่องที่
// มองไม่เห็นจากตัวเลขเลย — วันหนึ่งบินกี่รอบ · ต้องเปลี่ยนแบตกี่ก้อน ·
// รอบถี่จนไล่ตามตัวเองไม่ทันหรือเปล่า
//
// แผงจึงต้องแปลสามตัวนั้นเป็นผลลัพธ์ให้เห็นทันทีที่พิมพ์ ไม่ใช่รอไปเจอ
// ตอนบินจริงว่ารอบที่สองออกไม่ได้เพราะรอบแรกยังไม่กลับ
import React from 'react';
import { AlertTriangle, CalendarClock, Info } from 'lucide-react';
import CollapsibleSection from '../common/CollapsibleSection';
import { formatHm } from '../../lib/patrol';
import { formatDuration } from '../../lib/missionTime';

const Field = ({ label, hint, children }) => (
  <div style={{ flex: 1, minWidth: 0 }}>
    <span className="form-label" style={{ fontSize: '0.72rem', marginBottom: 2 }}>{label}</span>
    {children}
    {hint && <div className="field-hint">{hint}</div>}
  </div>
);

const Row = ({ label, value, accent }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val" style={accent ? { color: 'var(--accent-primary)' } : undefined}>{value}</span>
  </div>
);

/** นับถอยหลังแบบอ่านง่าย — "อีก 2 ชม. 15 นาที" */
function untilText(minutes) {
  if (!Number.isFinite(minutes)) return '—';
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return 'ถึงเวลาแล้ว';
  if (m < 60) return `อีก ${m} นาที`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `อีก ${h} ชม. ${rest} นาที` : `อีก ${h} ชม.`;
}

/**
 * @param {object} plan  จาก usePatrolPlan
 * @param {Date} now     เวลาปัจจุบัน (หน้าจอเป็นคนเดินนาฬิกาให้)
 * @param {string} [step]
 */
export function PatrolScheduleSection({ plan, now, step }) {
  const {
    startTime, setStartTime,
    endTime, setEndTime,
    intervalMin, setIntervalMin,
    schedule, scheduleCheck, nextRun, est,
  } = plan;

  const next = nextRun(now);
  const blocked = scheduleCheck.errors.length > 0;

  return (
    <CollapsibleSection
      id="patrolsched"
      title="ตารางเวลาลาดตระเวน"
      icon={<CalendarClock size={15} />}
      step={step}
      accent="var(--accent-yellow)"
      summary={schedule.valid
        ? `${startTime}–${endTime} · ทุก ${schedule.interval} นาที · ${schedule.runsPerDay} รอบ`
        : 'ยังตั้งไม่ครบ'}
      badge={blocked ? <span style={{ color: 'var(--accent-red)' }}>ต้องแก้</span> : null}
      defaultOpen
    >
      {/* ---- ช่วงเวลาทำงาน ---- */}
      <div style={{ display: 'flex', gap: 'var(--sp-2)', marginBottom: 'var(--sp-2)' }}>
        <Field label="เริ่มเวลา">
          <input
            type="time" className="donaus-input"
            value={startTime} onChange={(e) => setStartTime(e.target.value)}
          />
        </Field>
        <Field label="ถึงเวลา">
          <input
            type="time" className="donaus-input"
            value={endTime} onChange={(e) => setEndTime(e.target.value)}
          />
        </Field>
      </div>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>
        ตั้งให้ข้ามเที่ยงคืนได้ เช่น 22:00 ถึง 06:00 สำหรับลาดตระเวนกลางคืน
        · ตั้งเวลาเริ่มเท่ากับเวลาจบ = ทำงานทั้งวัน
      </div>

      {/* ---- ความถี่ ---- */}
      <Field label="ออกลาดตระเวนทุกกี่นาที">
        <input
          type="number" min={1} max={1440} step={5} className="donaus-input"
          value={intervalMin} onChange={(e) => setIntervalMin(e.target.value)}
        />
      </Field>
      <div className="chip-row" style={{ margin: 'var(--sp-2) 0 var(--sp-3)' }}>
        {[15, 30, 60, 120, 240].map((m) => (
          <button
            key={m}
            type="button"
            className={`chip${Number(intervalMin) === m ? ' is-on' : ''}`}
            onClick={() => setIntervalMin(m)}
          >
            {m >= 60 ? `ทุก ${m / 60} ชม.` : `ทุก ${m} นาที`}
          </button>
        ))}
      </div>

      {/* ---- ผลที่ได้จากสามตัวข้างบน ---- */}
      {schedule.valid && (
        <div className="stat-rows">
          <Row label="ช่วงเวลาทำงาน" value={`${(schedule.windowMin / 60).toFixed(1)} ชม.`} />
          <Row label="ออกลาดตระเวนวันละ" value={`${schedule.runsPerDay} รอบ`} accent />
          {est.seconds > 0 && (
            <>
              <Row label="บินรอบละ" value={formatDuration(est.seconds)} />
              <Row
                label="ว่างระหว่างรอบ"
                value={schedule.gapMin > 0 ? `${schedule.gapMin.toFixed(0)} นาที` : 'ไม่พอ'}
              />
              <Row label="สัดส่วนเวลาที่โดรนอยู่บนฟ้า" value={`${schedule.dutyPercent}%`} />
            </>
          )}
        </div>
      )}

      {/* ---- รอบต่อไป ---- */}
      {next && (
        <div
          className={`alert-box ${next.minutesAway < 1 ? 'ok' : 'info'}`}
          style={{ marginTop: 'var(--sp-3)' }}
        >
          <Info size={14} />
          <span>
            รอบต่อไป <b>{formatHm(schedule.times[next.index])}</b> — {untilText(next.minutesAway)}
            {next.minutesAway >= 1 && next.at && (
              <> ({next.at.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })})</>
            )}
          </span>
        </div>
      )}

      {/* ---- เวลาที่จะออกทั้งหมดในหนึ่งวัน ---- */}
      {schedule.times.length > 0 && schedule.times.length <= 48 && (
        <>
          <div className="panel-group-label">เวลาที่จะออกในหนึ่งวัน</div>
          <div className="chip-row">
            {schedule.times.map((t, i) => (
              <span
                key={`${t}-${i}`}
                className="chip"
                style={next && i === next.index
                  ? { borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }
                  : undefined}
              >
                {formatHm(t)}
              </span>
            ))}
          </div>
        </>
      )}

      {scheduleCheck.errors.map((e) => (
        <div key={e} className="alert-box danger" style={{ marginTop: 'var(--sp-2)' }}>
          <AlertTriangle size={14} /> <span>{e}</span>
        </div>
      ))}
      {scheduleCheck.warnings.map((w) => (
        <div key={w} className="alert-box warn" style={{ marginTop: 'var(--sp-2)' }}>
          <AlertTriangle size={14} /> <span>{w}</span>
        </div>
      ))}
    </CollapsibleSection>
  );
}

export default PatrolScheduleSection;
