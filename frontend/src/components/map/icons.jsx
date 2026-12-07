// ==========================================
// ไอคอนทั้งหมดที่ใช้บนแผนที่ Leaflet
// ==========================================
import L from 'leaflet';

// แก้ path ของไอคอน marker มาตรฐานของ Leaflet
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

/**
 * รูปโดรนสี่ใบพัดมองจากด้านบน
 *
 * วาดเป็นแขนกากบาท + วงใบพัดสี่วง เพราะเป็นรูปที่อ่านออกทันทีว่าหันหัวไปทางไหน
 * แม้ตอนย่อเหลือ 40 พิกเซล  แขนคู่หน้าใช้สีเน้นเพื่อชี้ทิศหัว ซึ่งเป็นข้อมูล
 * ที่ต้องรู้ตลอดเวลาระหว่างบิน
 *
 * @param {string} body   สีลำตัว
 * @param {string} arm    สีแขนและวงใบพัด
 * @param {string} nose   สีแขนคู่หน้า (ชี้ทิศหัวโดรน)
 * @param {string} rotor  สีจานใบพัดที่กำลังหมุน
 */
const droneSvg = (body, arm, nose, rotor) => `
  <svg viewBox="0 0 48 48" style="width:100%;height:100%;">
    <g stroke="${arm}" stroke-width="3.2" stroke-linecap="round">
      <line x1="24" y1="24" x2="11" y2="37" />
      <line x1="24" y1="24" x2="37" y2="37" />
    </g>
    <g stroke="${nose}" stroke-width="3.2" stroke-linecap="round">
      <line x1="24" y1="24" x2="11" y2="11" />
      <line x1="24" y1="24" x2="37" y2="11" />
    </g>
    <g fill="${rotor}" fill-opacity="0.35">
      <circle cx="11" cy="11" r="9" />
      <circle cx="37" cy="11" r="9" />
      <circle cx="11" cy="37" r="9" />
      <circle cx="37" cy="37" r="9" />
    </g>
    <g fill="none" stroke="${arm}" stroke-width="1.6">
      <circle cx="11" cy="37" r="9" />
      <circle cx="37" cy="37" r="9" />
    </g>
    <g fill="none" stroke="${nose}" stroke-width="1.6">
      <circle cx="11" cy="11" r="9" />
      <circle cx="37" cy="11" r="9" />
    </g>
    <rect x="17" y="17" width="14" height="16" rx="4" fill="${body}" stroke="${arm}" stroke-width="1.6" />
    <path d="M24 15.5 L28 21 H20 Z" fill="${nose}" />
  </svg>`;

/** ไอคอนโดรนจริง หมุนตามทิศหัว (heading) */
export const getDroneIcon = (heading) =>
  L.divIcon({
    className: 'drone-marker-icon',
    html: `<div style="transform: rotate(${heading || 0}deg); width:44px; height:44px; display:flex; align-items:center; justify-content:center; filter: drop-shadow(0px 3px 5px rgba(15,23,42,0.45)); transition: transform 0.2s ease;">
      ${droneSvg('#ffffff', '#334155', '#e11d48', '#94a3b8')}
    </div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    popupAnchor: [0, -22],
  });

/** ไอคอนโดรนจำลอง (Simulation) */
/**
 * ไอคอนโดรนจำลอง (Simulation)
 *
 * ป้ายเหนือหัวบอก "ช่วง" ของภารกิจ ไม่ใช่คำว่า SIM เฉย ๆ
 * เพราะสิ่งที่คนดูการจำลองอยากรู้คือ "ตอนนี้มันอยู่ช่วงไหนแล้ว" — โดยเฉพาะ
 * จังหวะที่เปลี่ยนจากบินภารกิจไปเป็นบินกลับตามเส้นที่วาดไว้  ถ้าป้ายเขียนว่า
 * SIM ตลอด ต้องนั่งเดาเอาจากตำแหน่งหมุดว่าข้ามช่วงไปหรือยัง
 *
 * @param {number} heading  ทิศหัวโดรน (องศา)
 * @param {string} [label]  ข้อความบนป้าย
 * @param {string} [color]  สีประจำช่วง
 */
export const getSimDroneIcon = (heading, label = 'SIM', color = '#2563eb') => {
  const safe = String(label).replace(/[<>&"]/g, '');
  return L.divIcon({
    className: 'drone-marker-icon sim-drone',
    html: `<div style="position:relative; width:44px; height:44px; display:flex; align-items:center; justify-content:center;">
      <div style="transform: rotate(${heading || 0}deg); width:44px; height:44px; display:flex; align-items:center; justify-content:center; filter: drop-shadow(0px 3px 6px rgba(15,23,42,0.55)); opacity:0.95; transition: transform 0.1s linear;">
        ${droneSvg('#e8ecf2', '#14181d', color, color)}
      </div>
      <div style="position:absolute; top:-18px; left:50%; transform:translateX(-50%); font-size:10px; font-weight:700; color:#14181d; background:${color}; padding:1px 7px; border-radius:999px; white-space:nowrap; box-shadow:0 2px 6px rgba(15,23,42,0.45);">${safe}</div>
    </div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    popupAnchor: [0, -22],
  });
};

/*
  ---- กฎการวางตำแหน่งหมุดในไฟล์นี้ ----

  Leaflet เลื่อน element ให้จุด iconAnchor ไปอยู่ตรงพิกัดพอดีอยู่แล้ว
  ห้ามใส่ transform: translate() ทับเข้าไปอีก เพราะจะกลายเป็นเลื่อนสองรอบ
  แล้วหมุดไปโผล่เยื้องจากจุดที่คลิกจริง

  และต้องระบุ iconSize ให้ตรงกับขนาดที่เรนเดอร์ออกมาจริง ๆ ด้วย
  ถ้าไม่ระบุ Leaflet ใช้ค่าปริยาย 12×12 แล้ววาง anchor ที่ (6,6) ซึ่งไม่ใช่
  กึ่งกลางของหมุดที่ใหญ่กว่านั้น
*/
export const dotIcon = (color, size = 12, border = '#ffffff') => {
  // ขอบ 2 px สองข้างนับเป็นขนาดจริงด้วย (box-sizing: border-box ทำให้
  // ขอบอยู่ในความกว้างแล้ว แต่ Leaflet ต้องรู้ขนาดเพื่อหากึ่งกลาง)
  const box = size;
  return L.divIcon({
    className: 'custom-wp-icon',
    html: `<div style="background:${color};width:${size}px;height:${size}px;border-radius:50%;border:2px solid ${border};box-shadow:0 1px 4px rgba(15,23,42,0.45);"></div>`,
    iconSize: [box, box],
    iconAnchor: [box / 2, box / 2],
  });
};

/**
 * แท่นจอด (สถานี) — จุดที่โดรนจะลงจอดจริง
 *
 * ทำเป็นวงกลมซ้อนสองชั้นเหมือนเป้าเฮลิพอร์ต เพราะต้องแยกออกจากหมุด waypoint
 * ให้ได้ในแวบเดียว  ถ้าใช้จุดกลม ๆ เหมือนกันหมด ผู้ใช้จะเข้าใจว่าจุดลงจอด
 * เป็นแค่ waypoint อีกจุดหนึ่ง แล้วไม่ทันสังเกตว่าปักผิดที่
 */
export const stationIcon = () =>
  L.divIcon({
    className: 'custom-wp-icon',
    html: `<div style="position:relative; width:30px; height:30px;
      display:flex; align-items:center; justify-content:center;
      border-radius:50%; background:rgba(74,222,128,0.22);
      border:2px solid #4ade80; box-shadow:0 2px 8px rgba(15,23,42,0.5);">
      <div style="width:10px; height:10px; border-radius:50%; background:#4ade80;"></div>
      <div style="position:absolute; top:-9px; left:32px; font-size:10px; font-weight:700;
        color:#bbf7d0; background:rgba(21,24,28,0.88); border:1px solid rgba(74,222,128,0.45);
        padding:1px 6px; border-radius:999px; white-space:nowrap;">สถานี</div>
    </div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

/**
 * หมุดจุดส่งของ
 *
 * ต้องโชว์ "ลำดับ" บนหมุด ไม่ใช่แค่จุดสี เพราะสิ่งที่คนดูแผนที่ส่งของอยากรู้
 * ที่สุดคือ "ไปหลังไหนก่อน" — ถ้าหมุดเหมือนกันหมด ต้องไล่จากเส้นเชื่อมทีละเส้น
 *
 * จุดที่ส่งแล้วเปลี่ยนเป็นสีเทาและหมุดจางลง แต่ยังอยู่บนแผนที่ เพื่อให้เห็นว่า
 * รอบนี้ทำอะไรไปแล้วบ้าง ไม่ใช่หายไปเลยแล้วเดาไม่ออกว่าเคยมีจุดตรงนั้น
 */
export const deliveryIcon = (order, label = '', done = false, selected = false) => {
  const bg = done ? '#4b5563' : selected ? '#fbbf24' : '#2f6fd0';
  const fg = done ? '#d1d5db' : selected ? '#14181d' : '#ffffff';
  const ring = selected ? '#fbbf24' : done ? '#6b7280' : '#bfdbfe';
  const safe = String(label || '').replace(/[<>&"]/g, '');
  return L.divIcon({
    className: 'custom-wp-icon',
    html: `<div style="position:relative; width:26px; height:26px;
      opacity:${done ? 0.6 : 1};">
      <div style="width:26px; height:26px; border-radius:50%; background:${bg};
        border:2px solid ${ring}; box-shadow:0 2px 6px rgba(15,23,42,0.55);
        display:flex; align-items:center; justify-content:center;
        font-size:12px; font-weight:700; color:${fg};">${order}</div>
      ${safe ? `<div style="position:absolute; top:2px; left:32px; font-size:10px;
        font-weight:700; color:#e6e9ed; background:rgba(21,24,28,0.88);
        border:1px solid rgba(70,78,89,0.9); padding:1px 6px; border-radius:999px;
        white-space:nowrap; max-width:140px; overflow:hidden;
        text-overflow:ellipsis;">${safe}</div>` : ''}
    </div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
};

export const squareIcon = (color) =>
  L.divIcon({
    className: 'custom-wp-icon',
    html: `<div style="background:${color};width:16px;height:16px;border-radius:6px;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.45);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });

export const waypointIcon = (bgColor, label = '') =>
  L.divIcon({
    className: 'custom-wp-icon',
    // เคยมี transform: translate(-2px,-2px) เพื่อชดเชยขอบหมุด แต่ index.css
    // ตั้ง box-sizing: border-box ไว้ทั้งหน้า ขอบจึงนับอยู่ในความกว้าง 12px แล้ว
    // การเลื่อนนั้นจึงเป็นการทำให้หมุดเยื้องจากพิกัดจริงไป 2 px เปล่า ๆ
    html: `<div style="position:relative; width:12px; height:12px;"><div style="background:${bgColor};width:12px;height:12px;border-radius:50%;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.5);"></div>${label}</div>`,
    iconSize: [12, 12],
    iconAnchor: [6, 6],
  });

/**
 * ป้ายความสูงติดหมุด
 *
 * ของรถไม่ต้องมี เพราะทุกจุดอยู่ระดับพื้นเท่ากันหมด  ของโดรนความสูงคือคำสั่ง
 * จริงที่ต่างกันได้ทุกจุด การเห็นตัวเลขบนแผนที่เลยจำเป็น — ไม่ใช่ต้องไปกดเปิด
 * ทีละหมุดถึงจะรู้ว่าจุดไหนบินสูงเท่าไร
 *
 * ใช้ป้ายพื้นเข้มตัวอักษรสว่าง ชุดเดียวกับป้ายวัดระยะใน DrawGuides เพื่อให้
 * ป้ายบนแผนที่ทั้งหมดดูเป็นตระกูลเดียวกัน และเข้ากับแผงสีเทาเข้มของหน้าเว็บ
 * (จุดที่ต่ำกว่าเกณฑ์ปลอดภัยจะเปลี่ยนเป็นพื้นแดงทึบ ให้เห็นสะดุดตาทันที)
 */
export const altitudeLabel = (altM, highlight = false) => `
  <div style="position:absolute; top:-9px; left:11px; font-size:10px; font-weight:700;
    color:${highlight ? '#fff' : '#e6e9ed'};
    background:${highlight ? 'rgba(185,28,28,0.92)' : 'rgba(20,23,28,0.82)'};
    border:1px solid ${highlight ? 'rgba(248,113,113,0.9)' : 'rgba(255,255,255,0.22)'};
    padding:1px 6px; border-radius:999px; white-space:nowrap;
    box-shadow:0 1px 3px rgba(0,0,0,0.5);">${altM} ม.</div>`;

export const arrowIcon = (bearing, color = '#2563eb') =>
  L.divIcon({
    className: 'arrow-icon',
    html: `<div style="transform: rotate(${bearing}deg); font-size:15px; color:${color}; text-shadow:0 0 3px rgba(255,255,255,0.9);">▲</div>`,
  });

/*
  หมุดปรับแผนที่ (warp)

  ตัวนี้ต้องแม่นที่สุดในไฟล์ เพราะตำแหน่งที่ลากไปวางกลายเป็น offset ของ
  "ทุกพิกัด" ในระบบ  ตอนลากเสร็จ Leaflet คืนค่าตำแหน่งของ "จุด anchor"
  ไม่ใช่กึ่งกลางที่ตาเห็น — ถ้าสองอย่างนี้ไม่ตรงกัน offset ที่ได้จะเพี้ยน
  ตามไปเท่านั้น และเพี้ยนทั้งระบบโดยไม่มีอะไรบอก
*/
export const warpIcon = () =>
  L.divIcon({
    className: 'custom-wp-icon',
    html: `<div style="background:var(--accent-red);width:24px;height:24px;border-radius:50%;border:2px solid white;box-shadow:0 2px 8px rgba(15,23,42,0.4);display:flex;align-items:center;justify-content:center;cursor:pointer;"><span style="color:white;font-size:14px;">🎯</span></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });

export const startLabel =
  '<div style="position:absolute; top:-22px; left:-15px; background:#f59e0b; color:#fff; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:999px; white-space:nowrap; box-shadow:0 2px 4px rgba(15,23,42,0.3);">START</div>';

export const endLabel =
  '<div style="position:absolute; top:-22px; left:-10px; background:#dc2626; color:#fff; font-size:10px; font-weight:bold; padding:2px 7px; border-radius:999px; white-space:nowrap; box-shadow:0 2px 4px rgba(15,23,42,0.3);">END</div>';

export default L;
