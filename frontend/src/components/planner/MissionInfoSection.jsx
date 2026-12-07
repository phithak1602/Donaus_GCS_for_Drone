// ==========================================
// สรุปข้อมูลภารกิจ + แผงจำลองการบิน
// ==========================================
import React from 'react';
import { Activity, BatteryWarning, Camera, Play, Pause, Square, Trash2 } from 'lucide-react';

import {
  batteryCheck, estimateMissionTime, formatApprox, formatDuration,
} from '../../lib/missionTime';
import { estimatePhotoCount } from '../../lib/survey';
import { SIM_PHASES } from '../../lib/simRoute';
import CollapsibleSection from '../common/CollapsibleSection';
import { DRONE_DEFAULTS } from '../../config';

export function MissionInfoSection({
  waypointCount, missionStats, hasPolygon, hasDownloaded, onClearDownloaded,
  points = [], board = null, warnings = [], plan = null, step,
}) {
  // คำนวณจากค่าจริงในบอร์ด ไม่ใช่ความเร็วสมมติ
  // เวลาของโดรนไม่ได้มีแค่ระยะ/ความเร็ว — การไต่ การกลับฐาน และการลงจอด
  // กินเวลารวมกันเป็นสัดส่วนใหญ่มาก โดยเฉพาะช่วงลงจอดสุดท้ายที่ช้าที่สุด
  const est = estimateMissionTime(points, board?.params, {
    altitudes: plan?.altitudes ?? DRONE_DEFAULTS.cruiseAlt,
    takeoffAlt: plan?.autoTakeoff ? Number(plan?.takeoffAlt) : 0,
    endAction: plan?.endAction ?? 'rtl',
    // ขากลับที่วาดเองมักไกลกว่า RTL เส้นตรง — ต้องส่งเข้าไปด้วย ไม่งั้นเวลาที่
    // ประมาณได้จะน้อยกว่าจริง แล้วสรุปว่าแบตพอทั้งที่ไม่พอ
    returnPath: plan?.returnPath ?? [],
    returnAlt: Number(plan?.returnAlt) || null,
    station: plan?.stationPoint ?? null,
    stationHoverAlt: Number(plan?.stationHoverAlt) || null,
    stationHoverSec: Number(plan?.stationHoverSec) || 0,
  });

  const batt = batteryCheck(est.seconds, DRONE_DEFAULTS.flightTimeMin, DRONE_DEFAULTS.reservePercent);

  const photos = plan?.surveyMode && plan?.camTrigger && plan?.survey?.usable
    ? estimatePhotoCount(missionStats.distance, plan.survey.triggerDistance)
    : 0;

  return (
    <CollapsibleSection
      id="info"
      title="ตรวจสอบก่อนบิน"
      icon={<Activity size={15} />}
      step={step}
      accent="var(--accent-primary)"
      summary={`${waypointCount} จุด · ${formatApprox(est.seconds)}`}
      badge={warnings.length > 0 ? `เตือน ${warnings.length}` : null}
      defaultOpen
    >
      {warnings.length > 0 && (
        <div className="alert-box warn" style={{ display: 'block' }}>
          {warnings.map((w) => <div key={w}>⚠ {w}</div>)}
        </div>
      )}

      <div className="stat-rows">
        <Row
          label="จุดบนแผนที่"
          value={(
            <>
              {waypointCount} จุด
              {waypointCount > 150 && (
                <div style={{ color: 'var(--accent-red)', fontSize: '0.7rem', marginTop: 2 }}>(ซ่อนหมุดกลางทาง)</div>
              )}
            </>
          )}
        />
        {hasPolygon && (
          <Row
            label="ขนาดพื้นที่"
            value={(
              <>
                {missionStats.area.toLocaleString(undefined, { maximumFractionDigits: 0 })} ตร.ม.
                <br />
                <span style={{ color: 'var(--accent-primary)', fontSize: '0.78rem' }}>
                  ({(missionStats.area / 1600).toFixed(2)} ไร่)
                </span>
              </>
            )}
          />
        )}
        <Row
          label="ระยะทางแนวราบ"
          value={missionStats.distance > 1000
            ? `${(missionStats.distance / 1000).toFixed(2)} กม.`
            : `${missionStats.distance.toFixed(0)} เมตร`}
        />
        {est.climbM > 0 && <Row label="ไต่ขึ้นรวม" value={`${est.climbM.toFixed(0)} ม.`} />}
      </div>

      {/* ---- เวลาบิน ---- */}
      <div className="section-divider">
        <div className="field-hint" style={{ marginBottom: 8 }}>
          อ้างอิงความเร็วบิน <b style={{ color: 'var(--text-primary)' }}>{est.speedKmh} กม./ชม.</b>
          {' '}({est.speed.toFixed(1)} ม./วิ){board?.fromBoard ? ' — อ่านจากบอร์ดแล้ว' : ' — ค่าปริยาย ยังไม่ได้อ่านจากบอร์ด'}
        </div>

        <TimeRow label="บินขึ้น" seconds={est.takeoffSeconds} />
        <TimeRow label="บินตามเส้นทาง" seconds={est.cruiseSeconds} />
        {est.climbSeconds > 0 && <TimeRow label="ไต่/ร่วงระหว่างทาง" seconds={est.climbSeconds} />}
        {est.returnSeconds > 0 && <TimeRow label="บินกลับฐาน" seconds={est.returnSeconds} />}
        {est.landSeconds > 0 && <TimeRow label="ลงจอด" seconds={est.landSeconds} />}
        {est.slowCorners > 0 && (
          <div className="field-hint" style={{ marginTop: 4 }}>
            มี {est.slowCorners} มุมที่ต้องชะลอเกือบหยุด — คิดรวมในเวลาบินตามเส้นทางแล้ว
          </div>
        )}

        <div className="total-row">
          <span>รวมเวลาบินประมาณ</span>
          <span className="total-value">{formatApprox(est.seconds)}</span>
        </div>
      </div>

      {/* ---- แบตเตอรี่ ---- */}
      <div className={`alert-box ${batt.fits ? 'info' : 'danger'}`} style={{ display: 'block' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, marginBottom: 4 }}>
          <BatteryWarning size={14} />
          {batt.fits
            ? `ใช้แบตราว ${batt.usedPercent}% ของหนึ่งก้อน`
            : `ต้องใช้แบต ${batt.batteries} ก้อน (${batt.usedPercent}% ของหนึ่งก้อน)`}
        </div>
        <div style={{ fontSize: '0.7rem', lineHeight: 1.6 }}>
          คิดจากเวลาบิน {DRONE_DEFAULTS.flightTimeMin} นาทีต่อก้อน และกันสำรองไว้
          {' '}{DRONE_DEFAULTS.reservePercent}% (บินได้จริง {formatDuration(batt.usableSeconds)})
          {!batt.fits && ' — ต้องแบ่งภารกิจเป็นหลายรอบ หรือลดพื้นที่ลง'}
        </div>
      </div>

      {photos > 0 && (
        <div className="alert-box info" style={{ display: 'block' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Camera size={14} /> จะถ่ายภาพราว {photos.toLocaleString()} ภาพ
          </div>
          <div style={{ fontSize: '0.7rem', marginTop: 4 }}>
            กดชัตเตอร์ทุก {plan.survey.triggerDistance.toFixed(1)} ม. — เผื่อพื้นที่การ์ดความจำและเวลาประมวลผลด้วย
          </div>
        </div>
      )}

      <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', margin: '12px 0 0', textAlign: 'center' }}>
        * ลากหมุดบนแผนที่เพื่อแก้ตำแหน่ง หรือคลิกขวาเพื่อลบ
      </p>

      {hasDownloaded && (
        <button
          className="donaus-btn outline"
          style={{ width: '100%', padding: '10px', marginTop: '12px', borderColor: 'var(--accent-red)', color: 'var(--accent-red)' }}
          onClick={onClearDownloaded}
        >
          <Trash2 size={18} /> ล้างเส้นทางที่ดึงมา
        </button>
      )}
    </CollapsibleSection>
  );
}

/**
 * แผงจำลองการบิน
 *
 * สิ่งที่แผงนี้ต้องตอบให้ได้คือ "โดรนจะบินตามที่วาดไว้ไหม" ซึ่งแปลว่า
 * ต้องบอกสามอย่างระหว่างเล่น: อยู่ช่วงไหน · สูงเท่าไร · ไปถึงไหนแล้ว
 *
 * ของเดิมบอกแค่ "Waypoint 3 / 12" ซึ่งใช้ตรวจขากลับไม่ได้เลย เพราะขากลับ
 * ไม่ได้อยู่ในชุด waypoint และช่วงลงจอดก็ไม่มีเลขจุดให้นับ
 *
 * @param {object} sim    จาก useSimulation
 * @param {Array} route   เส้นทางจาก buildSimRoute()
 * @param {string} [altFrameId] เฟรมความสูงที่เลือกไว้ — ใช้เตือนกรณีเลือก AMSL
 *        แต่ยังไม่รู้ความสูงพื้น (ยังไม่ได้ต่อบอร์ด) ซึ่งทำให้ช่วงไต่ขึ้นกับ
 *        ช่วงลงจอดในการจำลองผิดไปทั้งคู่
 */
export function SimulationSection({ sim, route = [], altFrameId = 'relative' }) {
  const {
    isSimulating, setIsSimulating, simSpeed, setSimSpeed,
    simPosition, simAlt, simAltAgl, simPhase, simDone, progress, reset,
    groundAlt = 0,
  } = sim;

  /*
    โชว์ "ความสูงเหนือพื้น" เป็นตัวเลขหลัก

    เฟรม AMSL ความสูงของแผนคือระดับน้ำทะเล ซึ่งบนดอยอาจเริ่มที่ ~340 ม.
    อยู่แล้ว ถ้าโชว์เลขนั้นตรง ๆ คนอ่านจะคิดว่าโดรนลอยสูง 370 เมตร ทั้งที่
    จริงอยู่เหนือพื้นแค่ 30 เมตร  จึงโชว์ค่าเหนือพื้นก่อน แล้ววงเล็บบอก AMSL
    ไว้ให้เทียบกับแผนที่การบิน
  */
  const useAmsl = groundAlt !== 0;

  const phase = SIM_PHASES[simPhase] || null;

  /*
    นับจุดแยกตามช่วง เพื่อให้เห็นตั้งแต่ก่อนกดเล่นว่าการจำลองรอบนี้ครอบคลุม
    ขากลับด้วยหรือเปล่า  ถ้าไม่โชว์ ผู้ใช้จะกดเล่นแล้วรอจนจบถึงจะรู้ว่า
    ลืมเปิดโหมดเส้นทางกลับฐานไว้
  */
  const counts = route.reduce((acc, n) => {
    acc[n.phase] = (acc[n.phase] || 0) + 1;
    return acc;
  }, {});
  const hasReturn = (counts.return || 0) > 0;
  const hasLand = (counts.land || 0) > 0;

  return (
    <CollapsibleSection
      id="sim"
      title="จำลองการบิน"
      icon={<Play size={15} />}
      accent="var(--accent-primary)"
      summary={isSimulating ? 'กำลังเล่น' : `${route.length} จุด`}
    >
      {route.length < 2 ? (
        <p className="field-hint" style={{ marginTop: 0 }}>
          ยังไม่มีเส้นทางให้จำลอง — กดคำนวณเส้นทางบินก่อน
        </p>
      ) : (
        <>
          {/* ---- ครอบคลุมช่วงไหนบ้าง ---- */}
          <div className="stat-rows" style={{ marginBottom: 'var(--sp-3)' }}>
            <SimRow k="จุดทั้งหมดที่จะเดิน" v={`${route.length} จุด`} />
            <SimRow
              k="ขากลับสถานี"
              v={hasReturn ? `รวมอยู่ด้วย (${counts.return} จุด)` : 'ไม่ได้วาดไว้'}
              accent={hasReturn}
            />
            <SimRow k="ช่วงลงจอด" v={hasLand ? 'รวมอยู่ด้วย' : 'ไม่มี (ลอยค้าง)'} accent={hasLand} />
          </div>

          {!hasReturn && (
            <div className="field-hint" style={{ marginBottom: 'var(--sp-3)' }}>
              อยากดูว่าโดรนบินกลับตามเส้นที่วาดไหม — เปิด &ldquo;เส้นทางกลับฐาน&rdquo;
              ในขั้นที่ 3 แล้ววาดเส้นกับปักจุดลงจอดก่อน
            </div>
          )}

          {altFrameId === 'absolute' && groundAlt === 0 && (
            <div className="alert-box warn" style={{ marginBottom: 'var(--sp-3)' }}>
              <span>
                เลือกเฟรม AMSL ไว้ แต่ยังไม่รู้ความสูงพื้น (ต้องต่อบอร์ดเพื่ออ่าน HOME ก่อน)
                {' '}— การจำลองจะถือว่าพื้นอยู่ที่ระดับน้ำทะเล ช่วงไต่ขึ้นกับช่วงลงจอดจึงยังเชื่อไม่ได้
              </span>
            </div>
          )}

          {/* ---- ความเร็ว ---- */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--sp-3)' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>ความเร็ว (ม./วิ)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-2)' }}>
              <button className="donaus-btn" style={{ padding: '2px 8px', minWidth: '28px' }} onClick={() => setSimSpeed(Math.max(1, simSpeed - 1))}>
                -
              </button>
              <span style={{ width: '30px', textAlign: 'center', fontWeight: 'bold' }}>{simSpeed}</span>
              <button className="donaus-btn" style={{ padding: '2px 8px', minWidth: '28px' }} onClick={() => setSimSpeed(Math.min(20, simSpeed + 1))}>
                +
              </button>
            </div>
          </div>
          <div className="field-hint" style={{ marginTop: 0, marginBottom: 'var(--sp-3)' }}>
            เป็นความเร็วแนวราบ — ช่วงไต่ขึ้นกับลงจอดจะช้าลงตามสัดส่วนจริงของโดรน
          </div>

          {/* ---- ปุ่มควบคุม ---- */}
          <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
            {!isSimulating ? (
              <button className="donaus-btn success" style={{ flex: 1 }} onClick={() => setIsSimulating(true)}>
                <Play size={18} /> {simDone ? 'เล่นอีกครั้ง' : 'เริ่ม'}
              </button>
            ) : (
              <button className="donaus-btn warn" style={{ flex: 1 }} onClick={() => setIsSimulating(false)}>
                <Pause size={18} /> พัก
              </button>
            )}
            <button className="donaus-btn danger-soft" style={{ flex: 1 }} onClick={reset}>
              <Square size={18} /> หยุด
            </button>
          </div>

          {/* ---- สถานะระหว่างเล่น ---- */}
          {simPosition && (
            <div style={{ marginTop: 'var(--sp-3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--sp-2)' }}>
                <span
                  className="chip"
                  style={{
                    background: phase ? `${phase.color}22` : 'var(--panel-bg-soft)',
                    borderColor: phase ? phase.color : 'var(--panel-border)',
                    color: phase ? phase.color : 'var(--text-secondary)',
                  }}
                >
                  {simDone ? 'จบภารกิจแล้ว' : (phase?.label ?? 'กำลังบิน')}
                </span>
                <span style={{ fontWeight: 700, fontFamily: "'Outfit', sans-serif" }}>
                  {simAltAgl.toFixed(1)}
                  <span style={{ fontSize: 'var(--fs-label)', fontWeight: 400, color: 'var(--text-secondary)' }}>
                    {' '}ม. เหนือพื้น
                    {useAmsl && ` (AMSL ${simAlt.toFixed(0)})`}
                  </span>
                </span>
              </div>

              <div className="bar-track">
                <div
                  className="bar-fill"
                  style={{
                    width: `${Math.round(progress * 100)}%`,
                    background: phase ? phase.color : 'var(--accent-primary)',
                  }}
                />
              </div>
              <div className="field-hint" style={{ textAlign: 'center', marginTop: 'var(--sp-1)' }}>
                เดินไปแล้ว {Math.round(progress * 100)}%
              </div>
            </div>
          )}
        </>
      )}
    </CollapsibleSection>
  );
}

const SimRow = ({ k, v, accent }) => (
  <div className="stat-row">
    <span className="lbl">{k}</span>
    <span className="val" style={accent ? { color: 'var(--accent-green)' } : undefined}>{v}</span>
  </div>
);

const Row = ({ label, value }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{value}</span>
  </div>
);

const TimeRow = ({ label, seconds }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{formatDuration(seconds)}</span>
  </div>
);

export default MissionInfoSection;
