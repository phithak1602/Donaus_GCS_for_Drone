// ==========================================
// การ์ดข้อมูลในแผงข้างของหน้า "สถานะโดรน"
// ==========================================
//
// การ์ดพวกนี้เคยลอยทับบนแผนที่เป็นสองคอลัมน์ ตอนนี้ย้ายเข้าแผงข้างแล้ว
// จึงใช้ .panel-card (พื้นทึบ) ไม่ใช่ .glass-card (โปร่ง+เบลอหลัง)
// เพราะการ์ดในแผงไม่ต้องให้เห็นแผนที่ทะลุ และ backdrop-filter หลายชั้น
// กินแรงเครื่องมากโดยไม่ได้อะไรกลับมา
//
// ค่าที่ต้องเห็นตลอดเวลา (ความสูง แบต โหมด GPS ลิงก์) ย้ายไปแถบ HUD
// ของ App แล้ว การ์ดที่นี่จึงเหลือแต่ "รายละเอียดที่ดูเป็นครั้ง ๆ" 
import React from 'react';
import {
  Activity, AlertTriangle, ArrowDown, ArrowUp, Battery, CheckCircle, Clock,
  Map as MapIcon, Mountain, Radio,
} from 'lucide-react';

import { estimateMissionTime, formatApprox, formatDuration } from '../../lib/missionTime';

const pad2 = (n) => n.toString().padStart(2, '0');

/** ชื่อทิศทางแบบ 8 ทิศ จากองศา */
const COMPASS = ['เหนือ', 'ตอน.เฉียงเหนือ', 'ตะวันออก', 'ตอน.เฉียงใต้', 'ใต้', 'ตต.เฉียงใต้', 'ตะวันตก', 'ตต.เฉียงเหนือ'];
const headingName = (deg) => COMPASS[Math.round(((deg || 0) % 360) / 45) % 8];

/**
 * โหมดบินที่ถือว่า "โดรนคุมตำแหน่งเองได้"
 *
 * ต่างจากรถตรงที่โหมดของ Copter บอกได้เลยว่าปล่อยมือจากรีโมตแล้วจะเกิดอะไรขึ้น
 * โหมดในกลุ่มนี้ปล่อยมือแล้วโดรนลอยอยู่กับที่  โหมดนอกกลุ่ม (STABILIZE, ACRO,
 * ALT_HOLD) ปล่อยมือแล้วมันจะไหลไปตามลม ซึ่งเป็นเรื่องที่ต้องรู้ทันที
 */
const POSITION_HOLD_MODES = ['LOITER', 'POSHOLD', 'AUTO', 'GUIDED', 'RTL', 'SMART_RTL', 'BRAKE', 'CIRCLE', 'LAND', 'AUTO_RTL'];

/** โหมดที่กำลังทำงานอัตโนมัติอยู่ — โชว์เป็นสีฟ้าเพื่อให้ต่างจากโหมดบินมือ */
const AUTO_MODES = ['AUTO', 'GUIDED', 'RTL', 'SMART_RTL', 'LAND', 'AUTO_RTL'];

/**
 * เตือนเมื่อลิงก์มีปัญหา — ต้องเห็นตลอดเวลา ไม่ใช่ซ่อนในแผงที่พับอยู่
 *
 *   linkAlive=false    ดองเกิลยังเสียบอยู่ แต่ไม่ได้ยินเสียงโดรนแล้ว
 *   portWriteDead      เขียนพอร์ตไม่ลง แพ็กเก็ตกำลังถูกทิ้งเงียบ ๆ
 *   posAge สูง         ตำแหน่งบนแผนที่ค้าง ไม่ใช่โดรนลอยนิ่ง
 *   rtkRetry.attempt   NTRIP หลุดและกำลังต่อใหม่ ความแม่นยำตกชั่วคราว
 */
export function LinkHealthBar({ telemetry }) {
  if (!telemetry || !telemetry.connected) return null;

  const items = [];
  const age = telemetry.heartbeatAge;
  if (telemetry.linkAlive === false) {
    items.push(age == null
      ? 'ยังไม่ได้รับสัญญาณจากโดรนเลย'
      : `ไม่ได้ยินเสียงโดรนมา ${Number(age).toFixed(0)} วินาที — วิทยุอาจขาดหรือโดรนดับ`);
  }
  if (telemetry.portWriteDead) {
    items.push('เขียนข้อมูลลงพอร์ตไม่ได้ — คำสั่งที่ส่งไปกำลังถูกทิ้ง');
  }
  if (Number(telemetry.posAge) > 5) {
    items.push(`ตำแหน่งบนแผนที่ค้างมา ${Number(telemetry.posAge).toFixed(0)} วินาที`);
  }
  const retry = telemetry.rtkRetry;
  if (retry && retry.attempt > 0) {
    items.push(`NTRIP หลุด — กำลังต่อใหม่ (ครั้งที่ ${retry.attempt})`);
  }
  if (!items.length) return null;

  return (
    <div className="link-health">
      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>{items.map((t) => <div key={t}>{t}</div>)}</div>
    </div>
  );
}

export function ArmModeCards({ telemetry }) {
  const heading = Math.round(telemetry.heading || 0);
  const auto = AUTO_MODES.includes(telemetry.mode);
  const holdsPosition = POSITION_HOLD_MODES.includes(telemetry.mode);
  const climb = Number(telemetry.climbRate || 0);

  return (
    <>
      <div className="tile-row">
        <div className="panel-card tile">
          {telemetry.armed ? <Activity size={22} color="var(--accent-red)" /> : <CheckCircle size={22} color="var(--accent-blue)" />}
          <span style={{ color: telemetry.armed ? 'var(--accent-red)' : 'var(--accent-blue)', fontSize: '0.75rem', fontWeight: 700 }}>
            {telemetry.armed ? 'ARMED' : 'DISARM'}
          </span>
        </div>
        <div className="panel-card tile">
          <CheckCircle size={22} color={auto ? 'var(--accent-blue)' : 'var(--accent-yellow)'} />
          <span style={{ color: auto ? 'var(--accent-blue)' : 'var(--accent-yellow)', fontSize: '0.75rem', fontWeight: 700 }}>
            {telemetry.mode}
          </span>
        </div>
      </div>

      {/* โหมดบินมือที่ไม่ล็อกตำแหน่ง = ปล่อยมือแล้วโดรนไหลตามลม ต้องบอกให้ชัด */}
      {telemetry.armed && !holdsPosition && (
        <div className="alert-box warn" style={{ marginTop: 'var(--sp-2)' }}>
          <AlertTriangle size={13} />
          <span>โหมด {telemetry.mode} ไม่ล็อกตำแหน่ง — ปล่อยมือจากรีโมตแล้วโดรนจะไหลตามลม</span>
        </div>
      )}

      {/* ความสูง + อัตราไต่ — ตัวเลขคู่แรกที่นักบินโดรนมอง */}
      <div className="panel-card">
        <div className="metric-row">
          <div>
            <div className="metric-label"><Mountain size={11} /> ความสูงจากจุดปล่อย</div>
            <div className="metric-value">
              {Number(telemetry.alt || 0).toFixed(1)} <span className="metric-unit">ม.</span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="metric-label">อัตราไต่</div>
            <div
              className="metric-value"
              style={{ color: climb > 0.3 ? 'var(--accent-green)' : climb < -0.3 ? 'var(--accent-yellow)' : undefined }}
            >
              {climb > 0.3 ? <ArrowUp size={14} /> : climb < -0.3 ? <ArrowDown size={14} /> : null}
              {Math.abs(climb).toFixed(1)} <span className="metric-unit">ม./วิ</span>
            </div>
          </div>
        </div>
        {telemetry.altAmsl != null && (
          <div className="metric-sub">เหนือระดับน้ำทะเล {Number(telemetry.altAmsl).toFixed(0)} ม.</div>
        )}
      </div>

      {/* ทิศหัวโดรน + ความเร็ว */}
      <div className="panel-card" style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-3)' }}>
        <div className="compass">
          <span className="compass-n">N</span>
          <div className="compass-needle" style={{ transform: `rotate(${heading}deg)` }}>➤</div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="metric-label">ทิศหัวโดรน</div>
          <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--accent-red)' }}>
            {heading}° <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 400 }}>{headingName(heading)}</span>
          </div>
        </div>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div className="metric-label">ความเร็ว</div>
          <div style={{ fontWeight: 700, fontSize: '1rem' }}>
            {Number(telemetry.speed || 0).toFixed(1)}{' '}
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 400 }}>ม./วิ</span>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * แบตเตอรี่ — การ์ดที่สำคัญที่สุดของโดรน
 *
 * ระบบเดิมเป็นรถ ตัวจับเวลาเติมน้ำมันก็พอ เพราะน้ำมันหมดแล้วรถแค่จอด
 * ของโดรน แบตหมดกลางอากาศคือของตกลงพื้น การ์ดนี้จึงต้องแสดง
 *   แรงดันต่อเซลล์  ตัวเลขที่บอกสภาพแบตตรงที่สุด (ต่ำกว่า 3.5 V คือต้องลงแล้ว)
 *   กระแสที่ดึงอยู่  บอกว่ากำลังทำงานหนักแค่ไหน
 *   เวลาบินสะสม     รอบนี้บินมานานแค่ไหนแล้ว
 */
export function BatteryCard({ telemetry, cellCount = 4 }) {
  const pct = Number(telemetry.battery || 0);
  const volts = telemetry.voltage;
  const perCell = volts && cellCount > 0 ? volts / cellCount : null;

  // เกณฑ์แบตลิเธียมโพลิเมอร์: 4.2 V เต็ม · 3.7 V ปกติ · 3.5 V ต้องลงจอด · 3.3 V เสียหาย
  const level = perCell == null
    ? (pct >= 50 ? 'ok' : pct >= 25 ? 'warn' : 'low')
    : (perCell >= 3.7 ? 'ok' : perCell >= 3.5 ? 'warn' : 'low');
  const color = level === 'ok' ? 'var(--accent-green)' : level === 'warn' ? 'var(--accent-yellow)' : 'var(--accent-red)';

  return (
    <div className="panel-card">
      <div className="card-title" style={{ color }}>
        <Battery size={14} /> แบตเตอรี่
      </div>

      <div className="metric-row" style={{ marginBottom: 8 }}>
        <div>
          <div className="metric-label">แรงดันรวม</div>
          <div className="metric-value" style={{ color }}>
            {volts != null ? volts.toFixed(2) : '—'} <span className="metric-unit">V</span>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="metric-label">ต่อเซลล์ ({cellCount}S)</div>
          <div className="metric-value" style={{ color }}>
            {perCell != null ? perCell.toFixed(2) : '—'} <span className="metric-unit">V</span>
          </div>
        </div>
      </div>

      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} />
      </div>
      <div className="bar-caption">
        <span>บอร์ดคำนวณเหลือ {pct}%</span>
        {telemetry.current != null && <span>ดึงอยู่ {Number(telemetry.current).toFixed(1)} A</span>}
      </div>

      {level === 'low' && (
        <div className="alert-box danger" style={{ marginTop: 8 }}>
          <AlertTriangle size={13} /> <span>แบตต่ำ — สั่ง RTL หรือลงจอดเดี๋ยวนี้</span>
        </div>
      )}
    </div>
  );
}

export function FlightTimerCard({
  flightTimer, setFlightTimer, isTimerRunning, setIsTimerRunning, telemetry, resetTo,
}) {
  return (
    <div className="panel-card">
      <div className="card-title" style={{ color: flightTimer === 0 ? 'var(--accent-red)' : 'var(--accent-yellow)', justifyContent: 'space-between' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Clock size={14} /> เวลาบินคงเหลือ
        </span>
        <span style={{ fontSize: '1.1rem' }}>
          {pad2(Math.floor(flightTimer / 60))}:{pad2(flightTimer % 60)}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>
        <button
          className="donaus-btn"
          style={{ flex: 1, padding: '6px', fontSize: '0.8rem', opacity: isTimerRunning ? 0.5 : 1 }}
          disabled={isTimerRunning}
          onClick={() => setIsTimerRunning(true)}
        >
          เริ่ม
        </button>
        <button
          className="donaus-btn"
          style={{ flex: 1, padding: '6px', fontSize: '0.8rem', opacity: !isTimerRunning ? 0.5 : 1 }}
          disabled={!isTimerRunning}
          onClick={() => setIsTimerRunning(false)}
        >
          หยุด
        </button>
        <button
          className="donaus-btn danger-soft"
          style={{ flex: 1, padding: '6px', fontSize: '0.8rem' }}
          onClick={() => setFlightTimer(resetTo)}
        >
          รีเซ็ต
        </button>
      </div>
      {telemetry.armed && (
        <div style={{ fontSize: '0.7rem', color: 'var(--accent-green)', marginTop: '6px', textAlign: 'center' }}>
          นับถอยหลังอัตโนมัติขณะติดอาวุธ
        </div>
      )}
    </div>
  );
}

/** สีตามคุณภาพ fix — RTK Fix เขียว, RTK Float ฟ้า, ที่เหลือเหลือง/แดง */
const fixColor = (status) => {
  if (status === 'RTK Fix') return 'var(--accent-green)';
  if (status === 'RTK Float') return 'var(--accent-blue)';
  if (status === '3D Fix' || status === 'DGPS') return 'var(--accent-yellow)';
  return 'var(--accent-red)';
};

export function GpsCards({ telemetry, showWaypoints, setShowWaypoints }) {
  const gpsCard = (title, status, sats) => {
    const color = fixColor(status);
    return (
      <div className="panel-card tile">
        <Radio size={20} color={color} />
        <div className="metric-label">{title}</div>
        <div style={{ color, fontSize: '0.85rem', fontWeight: 700, textAlign: 'center', lineHeight: '1.2' }}>
          {status || 'No Fix'}
          <br />({sats} Sats)
        </div>
      </div>
    );
  };

  // ตำแหน่งที่ใช้วาดบนแผนที่มาจากไหน
  const src = telemetry.posSource;
  const srcInfo =
    src === 'ekf'
      ? { label: 'ค่ารวมจากบอร์ด (EKF)', color: 'var(--accent-green)', hint: 'รวม RTK แล้ว' }
      : src === 'gps1'
        ? { label: 'GPS 1 ดิบ (สำรอง)', color: 'var(--accent-yellow)', hint: 'ยังไม่ได้ค่ารวมจากบอร์ด' }
        : { label: 'ยังไม่มีข้อมูล', color: 'var(--text-secondary)', hint: '' };

  return (
    <>
      <div className="tile-row">
        {gpsCard('GPS 1 (M10)', telemetry.gpsStatus, telemetry.sats)}
        {gpsCard('GPS 2 (RTK)', telemetry.gps2Status, telemetry.sats2)}
      </div>

      <div className="panel-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
          <span className="metric-label">ตำแหน่งที่ใช้</span>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: srcInfo.color }}>{srcInfo.label}</span>
        </div>
        {srcInfo.hint && <div className="metric-sub" style={{ textAlign: 'right' }}>{srcInfo.hint}</div>}
        <div className="mono-coord">
          {Number(telemetry.lat || 0).toFixed(7)}, {Number(telemetry.lng || 0).toFixed(7)}
        </div>
        <div className="bar-caption" style={{ marginTop: 4 }}>
          <span>สูง {Number(telemetry.alt || 0).toFixed(1)} ม.</span>
          {telemetry.gpsHdop != null && <span>HDOP {Number(telemetry.gpsHdop).toFixed(2)}</span>}
        </div>
      </div>

      {/*
        ใช้คลาส check-row เพื่อให้ได้ช่องติ๊กที่ระบบวาดเอง

        ของเดิมเป็นช่องติ๊กของระบบปฏิบัติการที่ถูกขยาย 1.2 เท่า ซึ่งทำให้มุม
        เหลี่ยมของมันเด่นขึ้นอีก 20% และ CSS สั่งให้มุมโค้งไม่ได้เลย
      */}
      <label
        className="panel-card check-row"
        style={{
          justifyContent: 'space-between', alignItems: 'center',
          marginBottom: 'var(--sp-3)',
        }}
      >
        <span style={{ color: 'var(--text-secondary)', fontWeight: 600, fontSize: '0.8rem' }}>
          แสดงเส้นทางบนแผนที่
        </span>
        <input
          type="checkbox"
          checked={showWaypoints}
          onChange={(e) => setShowWaypoints(e.target.checked)}
        />
      </label>
    </>
  );
}

export function ActiveMissionCard({ waypointCount, missionStats, points = [], board = null, altitude = null }) {
  if (waypointCount === 0) return null;
  const est = estimateMissionTime(points, board?.params, {
    altitudes: altitude?.cruiseAlt ?? 30,
    takeoffAlt: altitude?.autoTakeoff ? altitude?.takeoffAlt : 0,
    endAction: altitude?.endAction ?? 'rtl',
  });

  return (
    <div className="panel-card">
      <div className="card-title" style={{ color: 'var(--accent-blue)' }}>
        <MapIcon size={14} /> ภารกิจที่ใช้งานอยู่
      </div>
      <StatRow label="จุด Waypoint" value={`${waypointCount} จุด`} />
      <StatRow
        label="ระยะทางรวม"
        value={missionStats.distance > 1000 ? `${(missionStats.distance / 1000).toFixed(2)} กม.` : `${missionStats.distance.toFixed(0)} เมตร`}
      />
      <StatRow
        label="ขนาดพื้นที่"
        value={(
          <>
            {missionStats.area.toFixed(0)} ตร.ม.
            <br />
            <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)' }}>({(missionStats.area / 1600).toFixed(2)} ไร่)</span>
          </>
        )}
      />
      {altitude?.cruiseAlt != null && <StatRow label="ความสูงภารกิจ" value={`${altitude.cruiseAlt} ม.`} />}

      <div className="section-divider">
        <div className="metric-sub" style={{ marginBottom: 6 }}>
          อ้างอิงความเร็วบิน <b style={{ color: 'var(--text-primary)' }}>{est.speedKmh} กม./ชม.</b>
        </div>
        <StatRow label="บินตามเส้นทาง" value={formatDuration(est.cruiseSeconds)} />
        {est.returnSeconds > 0 && <StatRow label="บินกลับฐาน" value={formatDuration(est.returnSeconds)} />}
        {est.landSeconds > 0 && <StatRow label="ลงจอด" value={formatDuration(est.landSeconds)} />}
        <div className="total-row">
          <span>รวมเวลาบินประมาณ</span>
          <span className="total-value">{formatApprox(est.seconds)}</span>
        </div>
      </div>
    </div>
  );
}

const StatRow = ({ label, value }) => (
  <div className="stat-row">
    <span className="lbl">{label}</span>
    <span className="val">{value}</span>
  </div>
);
