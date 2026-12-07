// ==========================================
// แถบ HUD — ข้อมูลการบินที่เห็นตลอดเวลา ทุกหน้า
// ==========================================
//
// ทำไมต้องมี
// ---------
// ระบบเดิมเอาความสูง แบต GPS ไปไว้ในแผงที่พับเก็บได้ของหน้าสถานะ
// ผลคือตอนอยู่หน้า "วางแผนการบิน" ไม่มีทางรู้เลยว่าโดรนสูงเท่าไร แบตเหลือเท่าไร
// ต้องกดสลับไปหน้าสถานะเพื่อดู ซึ่งกลางการบินทำไม่ได้ (ตาต้องอยู่กับโดรน
// และมือต้องพร้อมคว้ารีโมต)
//
// GCS ระดับมืออาชีพทุกตัวตรึงแถบนี้ไว้ตลอด (Mission Planner, QGroundControl)
// เพราะข้อมูลชุดนี้คือสิ่งที่ตัดสินว่า "ต้องสั่งกลับฐานเดี๋ยวนี้ไหม"
//
// เกณฑ์ว่าอะไรควรอยู่บนนี้
// ----------------------
// ต้องเป็นค่าที่ "ถ้าไม่เห็นแล้วอาจตัดสินใจผิดจนโดรนตก" เท่านั้น
// ไม่ใช่ทุกอย่างที่วัดได้ — ไม่งั้นแถบจะยาวจนอ่านไม่ทันและไม่มีอะไรเด่น
//
//   โหมด      ปล่อยมือจากรีโมตแล้วโดรนจะทำอะไร
//   ARM       ใบพัดหมุนอยู่หรือยัง
//   ความสูง   ค่าที่กันชนพื้นและกันชนสิ่งกีดขวาง
//   ไต่/ร่วง   กำลังขึ้นหรือลง เร็วแค่ไหน
//   ความเร็ว   เทียบพื้น
//   แบต       เวลาที่เหลือก่อนต้องลง
//   GPS       ถ้าตกจาก RTK ตำแหน่งเชื่อไม่ได้แล้ว
//   ลิงก์      ยังสั่งงานได้อยู่ไหม
import React from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, Battery, Gauge, Mountain, Radio, Wifi, WifiOff,
} from 'lucide-react';

/** โหมดที่โดรนคุมตำแหน่งเองได้ — ปล่อยมือแล้วลอยนิ่ง */
const POSITION_HOLD_MODES = [
  'LOITER', 'POSHOLD', 'AUTO', 'GUIDED', 'RTL', 'SMART_RTL',
  'BRAKE', 'CIRCLE', 'LAND', 'AUTO_RTL',
];
/** โหมดที่กำลังทำงานอัตโนมัติ */
const AUTO_MODES = ['AUTO', 'GUIDED', 'RTL', 'SMART_RTL', 'LAND', 'AUTO_RTL'];

const Item = ({ label, icon, value, unit, tone, keyMetric, alert, title }) => (
  <div className={`hud-item${keyMetric ? ' is-key' : ''}${alert ? ' is-alert' : ''}`} title={title}>
    <span className="hud-label">{icon}{label}</span>
    <span className={`hud-value${tone ? ` is-${tone}` : ''}`}>
      {value}
      {unit && <span className="hud-unit">{unit}</span>}
    </span>
  </div>
);

/**
 * @param {object} telemetry            ค่าที่ไหลมาจาก WebSocket
 * @param {number} [cellCount]          จำนวนเซลล์แบต ใช้คำนวณแรงดันต่อเซลล์
 */
export function HudBar({ telemetry = {}, cellCount = 4 }) {
  const armed = !!telemetry.armed;
  const mode = telemetry.mode || '—';
  const auto = AUTO_MODES.includes(mode);
  const holdsPos = POSITION_HOLD_MODES.includes(mode);

  const alt = Number(telemetry.alt || 0);
  const climb = Number(telemetry.climbRate || 0);
  const speed = Number(telemetry.speed || 0);

  // ---- แบต: แรงดันต่อเซลล์บอกสภาพจริงกว่าเปอร์เซ็นต์ ----
  // เปอร์เซ็นต์ที่บอร์ดคำนวณเชื่อได้เฉพาะเมื่อตั้ง BATT_CAPACITY ไว้ถูกต้อง
  // ซึ่งส่วนใหญ่ไม่ได้ตั้ง  เกณฑ์ LiPo: 3.7 ปกติ · 3.5 ต้องลง · 3.3 เสียหาย
  // ต้องเช็คว่าเป็นตัวเลขจริงและมากกว่า 0 ไม่ใช่แค่ != null
  // บอร์ดอาจส่ง 0 มาช่วงก่อนที่เซนเซอร์แรงดันจะอ่านค่าได้
  const rawVolts = Number(telemetry.voltage);
  const volts = Number.isFinite(rawVolts) && rawVolts > 0 ? rawVolts : null;
  const perCell = volts != null && cellCount > 0 ? volts / cellCount : null;
  const pct = Number(telemetry.battery) || 0;
  const battTone = perCell == null
    ? (pct >= 50 ? 'good' : pct >= 25 ? 'warn' : 'bad')
    : (perCell >= 3.7 ? 'good' : perCell >= 3.5 ? 'warn' : 'bad');
  // ยังไม่มีข้อมูลเลย (ไม่มีทั้งแรงดันและเปอร์เซ็นต์) ไม่ใช่ "แบตต่ำ"
  // ถ้าไม่กันไว้ จะขึ้นเตือนแบตต่ำค้างตลอดตั้งแต่ยังไม่ได้ต่อบอร์ด
  const battKnown = perCell != null || pct > 0;
  const battLow = battTone === 'bad' && battKnown;

  // ---- GPS: เอาตัวที่ดีที่สุดมาแสดง ----
  const fix = telemetry.gps2Status || telemetry.gpsStatus || 'No Fix';
  const sats = telemetry.gps2Status ? telemetry.sats2 : telemetry.sats;
  const fixTone = fix === 'RTK Fix' ? 'good'
    : fix === 'RTK Float' ? 'info'
      : (fix === '3D Fix' || fix === 'DGPS') ? 'warn' : 'bad';

  // ---- ลิงก์: ต่ออยู่ไม่ได้แปลว่ายังคุยกันได้ ----
  // ดองเกิล USB เสียบอยู่ = connected แต่ถ้าวิทยุขาดหรือโดรนดับ
  // linkAlive จะเป็น false ซึ่งเป็นสถานะที่ต้องรู้ทันที
  const linkDead = telemetry.connected && telemetry.linkAlive === false;
  const linkTone = !telemetry.connected ? 'bad' : linkDead ? 'bad' : 'good';

  const prog = telemetry.missionProgress;
  const running = prog && prog.total > 0 && prog.type;
  const wp = telemetry.totalWaypoints > 0;

  return (
    <>
      <div className="hud" role="group" aria-label="ข้อมูลการบิน">
        <Item
          label="โหมด"
          value={mode}
          tone={auto ? 'info' : holdsPos ? undefined : 'warn'}
          title={holdsPos ? 'โหมดนี้ล็อกตำแหน่ง ปล่อยมือแล้วโดรนลอยนิ่ง'
            : 'โหมดนี้ไม่ล็อกตำแหน่ง ปล่อยมือแล้วโดรนจะไหลตามลม'}
        />
        <Item
          label="สถานะ"
          value={armed ? 'ARMED' : 'DISARM'}
          tone={armed ? 'bad' : 'info'}
          title={armed ? 'ใบพัดหมุนอยู่' : 'มอเตอร์ดับ ปลอดภัยที่จะเข้าใกล้'}
        />
        <Item
          label="ความสูง"
          icon={<Mountain size={10} />}
          value={alt.toFixed(1)}
          unit="ม."
          keyMetric
          title="ความสูงจากจุดปล่อย (relative)"
        />
        <Item
          label="ไต่/ร่วง"
          icon={climb > 0.3 ? <ArrowUp size={10} /> : climb < -0.3 ? <ArrowDown size={10} /> : null}
          value={Math.abs(climb).toFixed(1)}
          unit="ม./วิ"
          tone={climb > 0.3 ? 'good' : climb < -0.3 ? 'warn' : undefined}
        />
        <Item
          label="ความเร็ว"
          icon={<Gauge size={10} />}
          value={speed.toFixed(1)}
          unit="ม./วิ"
        />
        <Item
          label="แบตเตอรี่"
          icon={<Battery size={10} />}
          value={perCell != null ? volts.toFixed(1) : String(pct)}
          unit={perCell != null ? `V · ${perCell.toFixed(2)}/เซลล์` : '%'}
          tone={battKnown ? battTone : undefined}
          keyMetric
          alert={battLow}
          title={perCell != null
            ? `แรงดันรวม ${volts.toFixed(2)} V · ต่อเซลล์ ${perCell.toFixed(2)} V (${cellCount}S)`
            : 'ยังไม่ได้รับแรงดันแบตจากบอร์ด — แสดงเปอร์เซ็นต์ที่บอร์ดคำนวณแทน'}
        />

        <div className="hud-spacer" />

        {wp && (
          <Item
            label="Waypoint"
            value={`${telemetry.currentWaypoint || 0}/${telemetry.totalWaypoints}`}
            unit={telemetry.distanceToNext ? `· ${telemetry.distanceToNext} ม.` : ''}
            tone="info"
            title="จุดที่กำลังบินไป และระยะที่เหลือถึงจุดนั้น"
          />
        )}
        <Item
          label="GPS"
          icon={<Radio size={10} />}
          value={fix}
          unit={`${sats || 0} ดวง`}
          tone={fixTone}
          title="คุณภาพตำแหน่ง — ถ้าตกจาก RTK Fix ความแม่นยำหล่นจากเซนติเมตรเป็นเมตร"
        />
        <Item
          label="ลิงก์"
          icon={linkTone === 'good' ? <Wifi size={10} /> : <WifiOff size={10} />}
          value={!telemetry.connected ? 'ตัดอยู่' : linkDead ? 'ขาด' : 'ปกติ'}
          tone={linkTone}
          alert={linkDead}
          title={linkDead
            ? 'ดองเกิลยังเสียบอยู่ แต่ไม่ได้ยินเสียงโดรน — วิทยุอาจขาดหรือโดรนดับ'
            : 'การเชื่อมต่อกับบอร์ด'}
        />
        {telemetry.portWriteDead && (
          <Item
            label="พอร์ต"
            icon={<AlertTriangle size={10} />}
            value="เขียนไม่ได้"
            tone="bad"
            alert
            title="เขียนข้อมูลลงพอร์ตไม่ได้ — คำสั่งที่ส่งไปกำลังถูกทิ้ง"
          />
        )}
      </div>

      {/* แถบความคืบหน้า — โผล่เฉพาะตอนอัปโหลด/ดาวน์โหลดภารกิจ */}
      {running && (
        <div className="hud-progress">
          <div
            className="hud-progress-fill"
            style={{ width: `${Math.min(100, (prog.current / prog.total) * 100)}%` }}
          />
        </div>
      )}
    </>
  );
}

export default HudBar;
