// ==========================================
// คำนวณระยะห่างแนวบินจากกล้องและความสูง (งานสำรวจทางอากาศ)
// ==========================================
//
// ระบบเดิมเป็นรถตัดหญ้า ระยะห่างเส้นคือ "ความกว้างหน้าตัดหญ้า" ซึ่งเป็นค่าคงที่
// ของตัวเครื่อง  แต่ของโดรน ระยะห่างแนวบินขึ้นกับสองอย่างที่เปลี่ยนได้ตลอด
//
//   1. มุมรับภาพของกล้อง  (ขนาดเซนเซอร์ ÷ ความยาวโฟกัส)
//   2. ความสูงที่บิน       — ยิ่งสูง ภาพยิ่งกว้าง แนวบินยิ่งห่างได้
//
// แล้วต้องหักส่วนที่ภาพต้องซ้อนกัน (overlap) ออก ไม่งั้นซอฟต์แวร์ต่อภาพ
// (Pix4D / WebODM / Metashape) จะหาจุดร่วมระหว่างภาพไม่เจอ แล้วต่อภาพไม่ติด
//
// สูตร
// ----
//   ความกว้างภาพบนพื้น (footprint) = ขนาดเซนเซอร์ × ความสูง ÷ ความยาวโฟกัส
//   ระยะห่างแนวบิน                 = footprint ด้านกว้าง × (1 − ซ้อนข้าง)
//   ระยะกดชัตเตอร์                 = footprint ด้านยาว × (1 − ซ้อนหน้าหลัง)
//   GSD (ซม./พิกเซล)               = footprint ÷ จำนวนพิกเซล × 100
//
// GSD คือความละเอียดที่ได้จริงบนพื้น เป็นตัวเลขที่บอกว่างานนี้ใช้ได้ไหม
// (เช่น งานทำแผนที่แปลงเกษตรต้องการราว 2-5 ซม./พิกเซล)

import { CAMERA_PRESETS, SURVEY_DEFAULTS } from '../config.js';

/** หากล้องจาก id — ไม่เจอก็คืนตัวแรกในรายการ */
export function findCamera(id) {
  return CAMERA_PRESETS.find((c) => c.id === id) || CAMERA_PRESETS[0];
}

const clampPct = (v) => Math.min(95, Math.max(0, Number(v) || 0));

/**
 * คำนวณผลลัพธ์ของการบินสำรวจที่ความสูงหนึ่ง
 *
 * @param {object} opts
 * @param {object} opts.camera        กล้อง (จาก CAMERA_PRESETS หรือกำหนดเอง)
 * @param {number} opts.altitude      ความสูงเหนือพื้นที่ถ่าย (เมตร)
 * @param {number} opts.sideOverlap   ซ้อนข้าง (%)
 * @param {number} opts.frontOverlap  ซ้อนหน้า-หลัง (%)
 * @returns {{
 *   lineSpacing:number, triggerDistance:number, gsd:number,
 *   footprintW:number, footprintH:number, usable:boolean
 * }}
 */
export function surveyPlan({
  camera = findCamera(SURVEY_DEFAULTS.cameraId),
  altitude = 30,
  sideOverlap = SURVEY_DEFAULTS.sideOverlap,
  frontOverlap = SURVEY_DEFAULTS.frontOverlap,
} = {}) {
  const alt = Number(altitude);
  const focal = Number(camera?.focal);
  const sensorW = Number(camera?.sensorW);
  const sensorH = Number(camera?.sensorH);

  const blank = {
    lineSpacing: 0, triggerDistance: 0, gsd: 0,
    footprintW: 0, footprintH: 0, usable: false,
  };
  if (!(alt > 0) || !(focal > 0) || !(sensorW > 0) || !(sensorH > 0)) return blank;

  // ขนาดเซนเซอร์เป็นมิลลิเมตร ความสูงเป็นเมตร -> footprint ออกมาเป็นเมตรพอดี
  // เพราะหน่วยมิลลิเมตรตัดกันเองระหว่างตัวเศษกับตัวส่วน
  const footprintW = (sensorW * alt) / focal;
  const footprintH = (sensorH * alt) / focal;

  const side = clampPct(sideOverlap) / 100;
  const front = clampPct(frontOverlap) / 100;

  const imageW = Number(camera?.imageW) || 0;

  return {
    footprintW,
    footprintH,
    // แนวบินวางขนานกับด้านยาวของภาพ ระยะห่างจึงคุมด้วยด้านกว้างของภาพ
    lineSpacing: footprintW * (1 - side),
    triggerDistance: footprintH * (1 - front),
    // ซม./พิกเซล
    gsd: imageW > 0 ? (footprintW / imageW) * 100 : 0,
    usable: true,
  };
}

/**
 * ความสูงที่ต้องบินเพื่อให้ได้ความละเอียด (GSD) ตามต้องการ
 *
 * ใช้ตอนที่ผู้ใช้รู้ว่าอยากได้ภาพละเอียดเท่าไร แล้วอยากรู้ว่าต้องบินสูงแค่ไหน
 * ซึ่งเป็นวิธีวางแผนที่ตรงกับงานจริงมากกว่าการเดาความสูงแล้วมาดูว่าได้อะไร
 *
 * @param {object} camera
 * @param {number} gsdCm  ความละเอียดที่ต้องการ (ซม./พิกเซล)
 * @returns {number} ความสูงเป็นเมตร (0 = คำนวณไม่ได้)
 */
export function altitudeForGsd(camera, gsdCm) {
  const focal = Number(camera?.focal);
  const sensorW = Number(camera?.sensorW);
  const imageW = Number(camera?.imageW);
  const gsd = Number(gsdCm);
  if (!(focal > 0) || !(sensorW > 0) || !(imageW > 0) || !(gsd > 0)) return 0;
  // ย้อนสูตร gsd = (sensorW * alt / focal) / imageW * 100
  return (gsd * imageW * focal) / (sensorW * 100);
}

/**
 * ประมาณจำนวนภาพที่จะถ่ายได้ตลอดเส้นทาง
 *
 * มีผลกับพื้นที่การ์ดความจำและเวลาที่ใช้ประมวลผลต่อภาพ ซึ่งเป็นสองเรื่องที่
 * ทำให้งานสำรวจล้มบ่อยพอ ๆ กับแบตหมดกลางทาง
 */
export function estimatePhotoCount(pathLengthM, triggerDistanceM) {
  const d = Number(triggerDistanceM);
  const len = Number(pathLengthM);
  if (!(d > 0) || !(len > 0)) return 0;
  return Math.ceil(len / d) + 1;
}
