// ==========================================
// สถานะของ "แผนบิน" ทั้งหมด: รูปทรงที่วาด, ค่าตั้งเส้นทาง, ความสูงรายจุด
// และการแปลงเส้นทางเป็นรายการภารกิจของ ArduCopter
// ==========================================
import { useCallback, useMemo, useState } from 'react';
import * as turf from '@turf/turf';
import { generatePath } from '../lib/pathPlanner';
import {
  simplifyPath, auditPath, buildKeepOut, countObstacleCrossings, boardVisiblePath,
  checkVehicleClearance,
} from '../lib/simplify';
import { buildMissionItems } from '../lib/missionFormat';
import { pathLengthM, bearingDeg, angleDiff } from '../lib/geo';
import { checkReturnPath, returnPathStats } from '../lib/returnPath';
import { buildAltitudes, checkAltitudes, altitudeSummary, pointKey } from '../lib/altitude';
import { findCamera, surveyPlan } from '../lib/survey';
import {
  ALT_FRAMES, DRONE_DEFAULTS, MAV_FRAME_GLOBAL_RELATIVE_ALT, SURVEY_DEFAULTS,
} from '../config';

/**
 * มุมหักที่ทำให้โดรนต้อง "หยุดแล้วค่อยไปต่อ"
 *
 * ArduCopter ไม่ได้มีพารามิเตอร์ตายตัวเหมือน WP_PIVOT_ANGLE ของ Rover
 * แต่ตัวควบคุม S-Curve จะลดความเร็วลงตามความชันของมุม และเมื่อมุมชันเกินราว
 * 100° ความเร็วที่ผ่านโค้งได้จะเหลือน้อยมากจนเท่ากับหยุดสนิท
 *
 * ตรงหัวแถวของเส้นทางกวาดพื้นที่มีมุมแบบนี้ทุกแถว การนับจำนวนไว้ทำให้ผู้ใช้
 * เห็นว่าทำไมเวลาบินที่ประมาณได้ถึงนานกว่าที่คิดจากระยะทางอย่างเดียว
 */
export const SHARP_TURN_DEG = 100;

/** คำนวณพื้นที่ของ polygon (ตร.ม.) */
function polygonArea(poly) {
  if (!poly || poly.length < 3) return 0;
  try {
    const ring = [...poly];
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.abs(first[0] - last[0]) > 1e-9 || Math.abs(first[1] - last[1]) > 1e-9) ring.push(first);
    return turf.area(turf.polygon([ring.map((p) => [p[1], p[0]])]));
  } catch (e) {
    return 0;
  }
}

/**
 * @param {object} [options]
 * @param {object} [options.droneFootprint] {halfWidth, pivotRadius} รัศมีตัวโดรน (เมตร)
 *        ใช้ตรวจว่าเส้นทางเฉียดสิ่งกีดขวางใกล้เกินไปจนใบพัดกวาดโดนไหม
 * @param {number} [options.turnRadius]  รัศมีวงเลี้ยวที่โดรนใช้ผ่านหัวมุม (เมตร)
 * @param {number} [options.obstacleClearance]
 * @param {number} [options.routeLeadIn]  ระยะที่เดินอ้อมกว้างกว่าระยะตรวจ (เมตร)
 * @param {number} [options.fenceAltMax]  เพดาน FENCE_ALT_MAX ที่อ่านมาจากบอร์ด (เมตร)
 */
export function useMissionPlan(options = {}) {
  // ---- รูปทรงที่ผู้ใช้วาด ----
  const [savedLine, setSavedLine] = useState([]);
  const [savedPolygon, setSavedPolygon] = useState([]);
  const [obstacles, setObstacles] = useState([]);

  // ---- ค่าตั้งการกวาดพื้นที่ ----
  const [sweepSpacing, setSweepSpacing] = useState(20);

  /**
   * ระยะเผื่อรอบสิ่งกีดขวาง (เมตร)
   *
   * สิ่งกีดขวางที่วาดในระบบนี้คือ "เขตห้ามบิน" ในแนวราบ — เสาส่งไฟฟ้า
   * ต้นไม้สูง อาคาร  ระยะเผื่อต้องกว้างพอให้ใบพัดพ้นจริง บวกกับความคลาดเคลื่อน
   * ของ GPS และการดริฟต์ตามลม ซึ่งของโดรนกินที่มากกว่ารถพื้นดินหลายเท่า
   */
  const [obstacleClearance, setObstacleClearance] = useState(
    options.obstacleClearance ?? DRONE_DEFAULTS.obstacleClearance
  );
  const clearanceM = Math.max(0, Number(obstacleClearance) || 0);

  /**
   * ปัดหัวมุมที่ปลายแถวให้เป็นส่วนโค้ง
   *
   * เส้นทางกวาดปกติมีมุมฉากสองมุมติดกันที่ปลายแถว โดรนจะชะลอจนเกือบหยุด
   * ทั้งสองมุม ทำให้เสียเวลาและกินแบตมากกว่าที่ควร  การปัดเป็นส่วนโค้งทำให้
   * บินผ่านต่อเนื่องโดยไม่เปลี่ยนแนวแถวหรือลำดับการบิน
   */
  const [smoothCorners, setSmoothCorners] = useState(options.smoothCorners ?? true);
  const [cornerTurns, setCornerTurns] = useState(null);
  const [cornerRadius, setCornerRadius] = useState(options.cornerRadius ?? 8);
  const cornerR = smoothCorners ? Math.max(0, Number(cornerRadius) || 0) : 0;
  /** รัศมีต่ำสุดที่ยอมปัด — หัวมุมที่แคบกว่านี้จะข้ามไปไม่ปัด */
  const [cornerMinRadius, setCornerMinRadius] = useState(options.cornerMinRadius ?? 3);
  const cornerMinR = Math.min(cornerR, Math.max(0, Number(cornerMinRadius) || 0));

  const [sweepAngle, setSweepAngle] = useState(0);
  const [sweepDirection, setSweepDirection] = useState('horizontal');
  const [sweepStartH, setSweepStartH] = useState('top');
  const [sweepStartV, setSweepStartV] = useState('left');

  // ---- ความสูง (หัวใจของภารกิจโดรน) ----
  const [altMode, setAltMode] = useState('level');
  const [cruiseAlt, setCruiseAlt] = useState(DRONE_DEFAULTS.cruiseAlt);
  const [endAlt, setEndAlt] = useState(DRONE_DEFAULTS.cruiseAlt);
  /**
   * ความสูงที่ผู้ใช้กำหนดเองรายจุด — คีย์คือ "พิกัด" ของจุด ไม่ใช่ลำดับ
   *
   * ผูกด้วยลำดับไม่ได้ เพราะลำดับเปลี่ยนได้โดยผู้ใช้ไม่ได้สั่งสร้างเส้นทางใหม่
   * (แค่ปรับ "ระยะขาสั้นสุด" ตัวลดจุดก็ตัดจุดออกแล้วทุกจุดหลังจากนั้นเลื่อนขึ้น)
   * ความสูงที่ตั้งไว้จะย้ายไปอยู่กับจุดอื่นเงียบ ๆ ดูรายละเอียดที่ pointKey()
   */
  const [altOverrides, setAltOverrides] = useState({});
  const [takeoffAlt, setTakeoffAlt] = useState(DRONE_DEFAULTS.takeoffAlt);
  const [autoTakeoff, setAutoTakeoff] = useState(DRONE_DEFAULTS.autoTakeoff);
  const [endAction, setEndAction] = useState(DRONE_DEFAULTS.endAction);
  const [altFrameId, setAltFrameId] = useState(DRONE_DEFAULTS.altFrame);
  const [missionSpeed, setMissionSpeed] = useState('');

  /*
    ---- เส้นทางกลับฐาน + จุดลงจอด ----

    RTL ของ ArduCopter บิน "เส้นตรง" กลับ HOME ที่ความสูง RTL_ALT เสมอ
    ถ้าระหว่างทางมีเสาส่งไฟฟ้าหรืออาคารที่สูงกว่านั้น โดรนจะชนโดยบอร์ดไม่รู้
    เพราะ ArduPilot ไม่มีข้อมูลสิ่งกีดขวาง และไม่รู้ว่าเราวาดเขตห้ามบินไว้ไหน

    และ RTL ลงที่ HOME = จุดที่โดรนติดอาวุธ ไม่ใช่แท่นจอดที่เราอยากให้ลง

    สองค่านี้จึงให้ผู้ใช้กำหนดเองได้: ลากเส้นทางกลับที่ปลอดภัย และปักจุด
    ลงจอดจริง แล้วระบบจะต่อเป็น waypoint + LAND ให้แทนการใช้ RTL
  */
  const [returnPath, setReturnPath] = useState([]);
  const [stationPoint, setStationPoint] = useState(null);
  const [returnAlt, setReturnAlt] = useState(DRONE_DEFAULTS.returnAlt);
  const [stationHoverAlt, setStationHoverAlt] = useState(DRONE_DEFAULTS.stationHoverAlt);
  const [stationHoverSec, setStationHoverSec] = useState(DRONE_DEFAULTS.stationHoverSec);

  // ---- งานสำรวจ/ถ่ายภาพทางอากาศ ----
  const [surveyMode, setSurveyMode] = useState(false);
  const [cameraId, setCameraId] = useState(SURVEY_DEFAULTS.cameraId);
  const [sideOverlap, setSideOverlap] = useState(SURVEY_DEFAULTS.sideOverlap);
  const [frontOverlap, setFrontOverlap] = useState(SURVEY_DEFAULTS.frontOverlap);
  const [camTrigger, setCamTrigger] = useState(SURVEY_DEFAULTS.triggerDistance);

  const camera = useMemo(() => findCamera(cameraId), [cameraId]);
  const survey = useMemo(
    () => surveyPlan({ camera, altitude: Number(cruiseAlt) || 0, sideOverlap, frontOverlap }),
    [camera, cruiseAlt, sideOverlap, frontOverlap]
  );

  /**
   * ระยะห่างแนวบินที่ใช้จริง
   *
   * โหมดสำรวจคำนวณจากกล้องกับความสูง ผู้ใช้ไม่ต้องกรอกเอง — และไม่ควรกรอกเอง
   * เพราะถ้าตั้งกว้างกว่าที่กล้องครอบคลุม จะได้ภาพที่ต่อไม่ติดเป็นแถบ ๆ
   * ซึ่งรู้ตัวตอนกลับมาประมวลผลแล้ว ต้องออกไปบินใหม่ทั้งงาน
   */
  const effectiveSpacing = surveyMode && survey.usable
    ? Math.round(survey.lineSpacing * 10) / 10
    : Math.max(0.1, Number(sweepSpacing) || 0.1);

  // ---- โหมดเข้ากันได้กับ Mission Planner ----
  const [mpCompat, setMpCompat] = useState(true);
  const [simplifyTolerance, setSimplifyTolerance] = useState(DRONE_DEFAULTS.simplifyTolerance);
  const [minLegLength, setMinLegLength] = useState(DRONE_DEFAULTS.minLegLength);

  // WPNAV_RADIUS ที่อ่านได้จากบอร์ด หน่วยเมตร (null = ยังไม่ได้อ่าน)
  const [vehicleWpRadius, setVehicleWpRadius] = useState(null);
  // เขียนกลับลงบอร์ดตอนอัปโหลดไหม (ปิดไว้เป็นค่าเริ่มต้น เพื่อไม่ทับค่าที่จูนไว้)
  const [writeWpRadius, setWriteWpRadius] = useState(DRONE_DEFAULTS.writeWpRadius);
  const [wpRadiusOverride, setWpRadiusOverride] = useState('');

  const effectiveWpRadius =
    vehicleWpRadius != null && vehicleWpRadius > 0 ? vehicleWpRadius : DRONE_DEFAULTS.fallbackWpRadius;

  // ---- ผลลัพธ์ ----
  const [rawWaypoints, setRawWaypoints] = useState([]); // เส้นทางเต็มก่อนลดจุด (ใช้วาดบนแผนที่)
  const [missionStats, setMissionStats] = useState({ distance: 0, area: 0 });
  const [generateWarnings, setGenerateWarnings] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // พื้นที่ห้ามเข้า คำนวณใหม่เมื่อสิ่งกีดขวางเปลี่ยนเท่านั้น (คำนวณค่อนข้างหนัก)
  const keepOut = useMemo(() => buildKeepOut(obstacles, clearanceM), [obstacles, clearanceM]);
  // รูปสิ่งกีดขวางจริง (ไม่ขยายขอบ) ใช้ตรวจด่านสุดท้ายก่อนอัปโหลด
  const strictObstacles = useMemo(() => buildKeepOut(obstacles, 0), [obstacles]);

  /** เส้นทางที่จะส่งให้โดรนจริง — ลดจุดแล้วถ้าเปิดโหมด Mission Planner */
  const uploadPlan = useMemo(() => {
    if (rawWaypoints.length < 2) {
      return {
        points: rawWaypoints, removed: 0, minLeg: 0, maxError: 0, restored: 0,
        crossings: 0, warnings: [], sharpTurns: 0, boardCrossings: 0, vehicle: null,
      };
    }
    let result = mpCompat
      ? simplifyPath(rawWaypoints, {
        tolerance: simplifyTolerance,
        minLegLength,
        keepOut,
        roundCorners: options.roundCorners || false,
        /**
         * ห้ามลดจุดจนส่วนโค้งที่ปัดหัวมุมไว้หายไป
         *
         * ตัวลดจุดดูแค่ระยะเบี่ยง จุดบนโค้งจึงถูกมองว่าตัดทิ้งได้เสมอ
         * พอตัดแล้วมุมกลับไปชันเท่าเดิม โดรนก็กลับไปหยุดที่หัวแถวเหมือนไม่ได้ปัด
         */
        maxTurnDeg: cornerR > 0 ? SHARP_TURN_DEG : (options.maxWaypointTurnDeg || 0),
        // จุดที่ชิดกันกว่า WPNAV_RADIUS บอร์ดจะถือว่าถึงพร้อมกันแล้วข้ามไป
        minWaypointGap: effectiveWpRadius,
        curveKeepDeg: cornerR > 0 ? 12 : (options.curveKeepDeg || 0),
      })
      : { points: rawWaypoints, removed: 0, minLeg: 0, maxError: 0, restored: 0 };

    const warnings = auditPath(result.points, { wpRadius: effectiveWpRadius });
    const { count: crossings, firstIndex } = countObstacleCrossings(result.points, strictObstacles);
    if (crossings > 0) {
      warnings.unshift(
        `อันตราย: เส้นทางยังตัดผ่านเขตห้ามบิน ${crossings} ช่วง (ช่วงแรกที่จุดที่ ${firstIndex + 1}) — `
        + 'กรุณาปรับรูปเขตห้ามบิน เพิ่มระยะห่างแนวบิน หรือเปลี่ยนองศาการกวาด'
      );
    }

    /**
     * นับมุมชันที่ "เหลือจริง" บนเส้นทางที่จะส่งขึ้นโดรน
     *
     * ต่างจาก cornerTurns ซึ่งนับตอนสร้างเส้นทาง ก่อนผ่านตัวลดจุด
     * ตัวเลขสองตัวนี้ไม่เท่ากันได้ และตัวที่ผู้ใช้ต้องเชื่อคือตัวนี้
     */
    let sharpTurns = 0;
    for (let i = 1; i < result.points.length - 1; i += 1) {
      const turn = Math.abs(angleDiff(
        bearingDeg(result.points[i - 1], result.points[i]),
        bearingDeg(result.points[i], result.points[i + 1])
      ));
      if (turn > SHARP_TURN_DEG) sharpTurns += 1;
    }

    /**
     * ปัดมุมไว้แล้วแต่โดรนยังหยุด เพราะ WPNAV_RADIUS กินโค้งทิ้ง
     *
     * บอร์ดถือว่าถึงจุดแล้วเมื่อเข้าใกล้กว่า WPNAV_RADIUS จุดบนส่วนโค้งที่ห่างกัน
     * น้อยกว่านั้นจึงถูกข้ามรวดเดียว เหลือแต่หัวมุมเดิม
     * เส้นแบ่งอยู่ที่รัศมีปัดมุมต้องเกินสองเท่าของ WPNAV_RADIUS
     */
    if (cornerR > 0 && sharpTurns > 0 && effectiveWpRadius >= cornerR / 2) {
      warnings.unshift(
        `การปัดหัวมุมไม่มีผล เพราะ WPNAV_RADIUS ของบอร์ด (${effectiveWpRadius} ม.) กว้างเกินไป`
        + `เมื่อเทียบกับรัศมีที่ใช้ปัดมุม (${cornerR} ม.) — บอร์ดจะข้ามจุดบนส่วนโค้งทั้งชุด `
        + `แล้วหยุดที่หัวมุมเดิม  แก้ด้วยการตั้งรัศมีปัดมุมให้เกิน `
        + `${(effectiveWpRadius * 2).toFixed(1)} ม. หรือลด WPNAV_RADIUS ในบอร์ดลง`
      );
    }

    /**
     * ด่านสุดท้าย: เส้นทางที่ "บอร์ดบินจริง" ยังเลี่ยงเขตห้ามบินได้ไหม
     *
     * ตรวจเส้นทางที่เราวางไว้อย่างเดียวไม่พอ เพราะบอร์ดข้ามจุดที่ชิดกันกว่า
     * WPNAV_RADIUS ถ้าจุดที่ถูกข้ามคือจุดที่วางไว้เพื่ออ้อม โดรนจะตัดตรงเข้าหา
     * สิ่งกีดขวางทันที และบอร์ดไม่รู้จักสิ่งกีดขวางเลย จึงไม่มีอะไรหยุดมันได้
     */
    const boardPath = boardVisiblePath(result.points, effectiveWpRadius);
    const boardCross = countObstacleCrossings(boardPath, strictObstacles);
    if (boardCross.count > crossings) {
      warnings.unshift(
        `อันตราย: บอร์ดจะข้ามจุดที่ชิดกันกว่า WPNAV_RADIUS (${effectiveWpRadius} ม.) `
        + `แล้วบินตัดผ่านเขตห้ามบิน ${boardCross.count} ช่วง ทั้งที่เส้นทางที่วางไว้ไม่ตัดเลย — `
        + 'ลด WPNAV_RADIUS ในบอร์ดลง หรือเพิ่มระยะเผื่อรอบสิ่งกีดขวางให้ทางอ้อมกว้างขึ้น'
      );
    }

    /**
     * เส้นทางที่วางคือเส้นทางของ "จุด GPS" กลางลำ ไม่ใช่ขอบใบพัด
     *
     * ระยะเผื่อจึงต้องกว้างกว่ารัศมีตัวโดรน บวกความคลาดเคลื่อนของตำแหน่ง
     * ถ้าตั้งเท่ากับรัศมีพอดี ลมพัดนิดเดียวใบพัดก็เข้าไปในเขตห้ามบินแล้ว
     */
    const foot = options.droneFootprint;
    let vehicle = null;
    if (foot && obstacles.length) {
      vehicle = checkVehicleClearance(result.points, obstacles, {
        halfWidth: foot.halfWidth,
        pivotRadius: foot.pivotRadius,
        pivotAngleDeg: SHARP_TURN_DEG,
      });
      if (vehicle.bodyHits > 0) {
        warnings.unshift(
          `อันตราย: ระยะเผื่อรอบสิ่งกีดขวาง (${clearanceM} ม.) แคบกว่ารัศมีตัวโดรน `
          + `(${foot.halfWidth.toFixed(2)} ม.) — ใบพัดจะกวาดโดนสิ่งกีดขวาง ${vehicle.bodyHits} จุด `
          + `ให้ตั้งระยะเผื่ออย่างน้อย ${foot.halfWidth.toFixed(2)} ม.`
        );
      }
    }

    return {
      ...result,
      crossings,
      crossingIndex: firstIndex,
      warnings,
      sharpTurns,
      boardCrossings: boardCross.count,
      vehicle,
    };
  }, [rawWaypoints, mpCompat, simplifyTolerance, minLegLength, keepOut, strictObstacles,
    effectiveWpRadius, options.roundCorners, options.maxWaypointTurnDeg,
    options.curveKeepDeg, cornerR, options.droneFootprint, obstacles, clearanceM]);

  // ---- ความสูงของทุกจุดที่จะส่งขึ้นโดรน ----
  const altitudes = useMemo(
    () => buildAltitudes(uploadPlan.points, {
      mode: altMode,
      cruiseAlt: Number(cruiseAlt),
      endAlt: Number(endAlt),
      overrides: altOverrides,
    }),
    [uploadPlan.points, altMode, cruiseAlt, endAlt, altOverrides]
  );

  const altFrame = useMemo(
    () => ALT_FRAMES.find((f) => f.id === altFrameId) || ALT_FRAMES[0],
    [altFrameId]
  );

  const altCheck = useMemo(
    () => checkAltitudes(altitudes, {
      minAlt: DRONE_DEFAULTS.minAlt,
      takeoffAlt: autoTakeoff ? Number(takeoffAlt) : 0,
      fenceAltMax: options.fenceAltMax ?? null,
      frameId: altFrameId,
    }),
    [altitudes, autoTakeoff, takeoffAlt, options.fenceAltMax, altFrameId]
  );

  /*
    ตรรกะอยู่ใน lib/returnPath.js เพราะภารกิจส่งของใช้ด่านตรวจชุดเดียวกันเป๊ะ ๆ
    ถ้าแยกกันเขียน วันหนึ่งจะแก้ที่นี่แล้วหน้าส่งของยังปล่อยภารกิจที่ลงผิดจุดได้
  */
  /**
   * จุดสุดท้ายของภารกิจ = จุดที่เส้นทางกลับเริ่มจริง
   *
   * ใช้ชุดเดียวกับที่ส่งขึ้นบอร์ด (uploadPlan.points) ไม่ใช่ rawWaypoints
   * เพราะตัวลดจุดอาจตัดจุดท้าย ๆ ออก แล้วจุดจบจริงจะคนละจุดกับที่เห็นตอนวาด
   */
  const missionEnd = useMemo(
    () => (uploadPlan.points.length > 0 ? uploadPlan.points[uploadPlan.points.length - 1] : null),
    [uploadPlan.points]
  );

  const returnCheck = useMemo(
    () => checkReturnPath({
      endAction,
      returnPath,
      station: stationPoint,
      obstacles: strictObstacles,
      missionEnd,
    }),
    [endAction, returnPath, stationPoint, strictObstacles, missionEnd]
  );

  const returnStats = useMemo(
    () => returnPathStats(returnPath, stationPoint, missionEnd),
    [returnPath, stationPoint, missionEnd]
  );

  const altStats = useMemo(
    () => altitudeSummary(altitudes, autoTakeoff ? Number(takeoffAlt) : 0),
    [altitudes, autoTakeoff, takeoffAlt]
  );

  const generate = useCallback(() => {
    setIsGenerating(true);
    // หน่วงเล็กน้อยให้เบราว์เซอร์ได้วาด spinner ก่อนเริ่มคำนวณหนัก ๆ
    setTimeout(() => {
      try {
        const result = generatePath({
          savedLine,
          savedPolygon,
          obstacles,
          sweepSpacing: effectiveSpacing,
          cornerRadius: cornerR,
          cornerMinRadius: cornerMinR,
          pivotAngleDeg: SHARP_TURN_DEG,
          wpRadius: effectiveWpRadius,
          sweepAngle,
          sweepDirection,
          sweepStartH,
          sweepStartV,
          // เดินอ้อมกว้างกว่าระยะตรวจได้ เพื่อให้มีเนื้อที่ตัดโค้งตรงรอยต่อ
          // (ตัวตรวจยังใช้ระยะจริง เส้นทางจึงไม่ได้ปลอดภัยน้อยลง)
          obstacleClearance: clearanceM != null
            ? clearanceM + (options.routeLeadIn || 0)
            : undefined,
        });
        setRawWaypoints(result.waypoints);
        setMissionStats({ distance: result.distance, area: result.area });
        setCornerTurns(result.cornerTurns || null);
        setGenerateWarnings(result.warnings || []);
        // เส้นทางใหม่ = ดัชนีจุดเปลี่ยนหมด ความสูงรายจุดที่ตั้งไว้เดิมจะไปตกที่จุดอื่น
        // ล้างทิ้งดีกว่าปล่อยให้ความสูงไปโผล่ผิดที่โดยไม่มีใครรู้
        setAltOverrides({});
        if (result.truncated) {
          alert(
            'จำนวนจุดมีมากเกินไป (30,000 จุด) ระบบตัดจบการคำนวณเพื่อป้องกันเบราว์เซอร์ค้าง\n'
            + 'กรุณาเพิ่ม "ระยะห่างแนวบิน" ให้มากขึ้น'
          );
        }
      } finally {
        setIsGenerating(false);
      }
    }, 50);
  }, [savedLine, savedPolygon, obstacles, effectiveSpacing, cornerR, cornerMinR,
    effectiveWpRadius, sweepAngle, sweepDirection, sweepStartH, sweepStartV,
    clearanceM, options.routeLeadIn]);

  /** แปลงเส้นทาง + ความสูง เป็นรายการภารกิจของ ArduCopter (index 0 = HOME) */
  const buildItems = useCallback(
    (home) => buildMissionItems(uploadPlan.points, {
      home: home && home.lat ? [home.lat, home.lng] : null,
      homeAlt: home?.alt ?? 0,
      altitudes,
      frame: altFrame.value ?? MAV_FRAME_GLOBAL_RELATIVE_ALT,
      autoTakeoff,
      takeoffAlt: Number(takeoffAlt) || DRONE_DEFAULTS.takeoffAlt,
      endAction,
      missionSpeed: missionSpeed !== '' && Number(missionSpeed) > 0 ? Number(missionSpeed) : null,
      camTriggerDist: surveyMode && camTrigger && survey.usable
        ? Math.round(survey.triggerDistance * 10) / 10
        : null,
      returnPath,
      returnAlt: Number(returnAlt),
      station: stationPoint,
      stationHoverAlt: Number(stationHoverAlt),
      stationHoverSec: Number(stationHoverSec),
    }),
    [uploadPlan.points, altitudes, altFrame, autoTakeoff, takeoffAlt, endAction,
      missionSpeed, surveyMode, camTrigger, survey,
      returnPath, returnAlt, stationPoint, stationHoverAlt, stationHoverSec]
  );

  /**
   * ตั้งความสูงเฉพาะจุด — ส่ง null เพื่อคืนค่ากลับไปใช้ค่ากลาง
   *
   * รับเป็น "ลำดับจุด" เพราะนั่นคือสิ่งที่หน้าจอมี (กดหมุด หรือพิมพ์เลขจุด)
   * แล้วแปลงเป็นคีย์พิกัดให้ตรงนี้ที่เดียว
   */
  const setPointAlt = useCallback((index, alt) => {
    const key = pointKey(uploadPlan.points[index]);
    if (key === null) return;
    setAltOverrides((prev) => {
      const next = { ...prev };
      if (alt === null || alt === '' || !Number.isFinite(Number(alt))) delete next[key];
      else next[key] = Number(alt);
      return next;
    });
  }, [uploadPlan.points]);

  /** ลบความสูงที่กำหนดเองของจุดหนึ่ง โดยอ้างด้วยคีย์พิกัดตรง ๆ */
  const clearPointAltByKey = useCallback((key) => {
    setAltOverrides((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, key)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const clearPointAlts = useCallback(() => setAltOverrides({}), []);

  /**
   * ความสูงที่กำหนดเองไว้ พร้อมลำดับจุดปัจจุบัน — ใช้แสดงรายการให้ผู้ใช้กดลบ
   *
   * `orphans` คือค่าที่ตั้งไว้กับจุดซึ่งไม่อยู่บนเส้นทางแล้ว (ถูกตัวลดจุดตัดออก
   * หรือถูกลากย้ายไป)  ต้องบอกผู้ใช้ ไม่ใช่เงียบ ๆ เพราะเขาตั้งค่าไว้แล้วมันไม่มีผล
   */
  const altOverrideList = useMemo(() => {
    const list = [];
    const seen = new Set();
    uploadPlan.points.forEach((pt, i) => {
      const key = pointKey(pt);
      if (key === null || !Object.prototype.hasOwnProperty.call(altOverrides, key)) return;
      seen.add(key);
      list.push({ index: i, key, alt: altOverrides[key] });
    });
    const orphans = Object.keys(altOverrides).filter((k) => !seen.has(k)).length;
    return { list, orphans };
  }, [uploadPlan.points, altOverrides]);

  // แก้ไขเส้นทางโดยตรง (ลากหมุด / ลบหมุด / นำเข้าไฟล์)
  // ต้องคง "ขนาดพื้นที่" ไว้ ไม่งั้นตัวเลขจะหายทันทีที่ลากหมุดหนึ่งครั้ง
  const setWaypointsDirect = useCallback((points) => {
    setRawWaypoints(points);
    setMissionStats((prev) => ({ distance: pathLengthM(points), area: prev.area }));
  }, []);

  const clearAll = useCallback(() => {
    setSavedLine([]);
    setSavedPolygon([]);
    setObstacles([]);
    setRawWaypoints([]);
    setMissionStats({ distance: 0, area: 0 });
    setAltOverrides({});
    setReturnPath([]);
    setStationPoint(null);
  }, []);

  const loadPlan = useCallback((data) => {
    const poly = data.savedPolygon || [];
    setSavedPolygon(poly);
    setSavedLine(data.savedLine || []);
    setObstacles(data.obstacles || []);
    const wps = data.generatedWaypoints || [];
    setRawWaypoints(wps);
    setMissionStats({ distance: pathLengthM(wps), area: polygonArea(poly) });
    setReturnPath(Array.isArray(data.returnPath) ? data.returnPath : []);
    setStationPoint(Array.isArray(data.stationPoint) ? data.stationPoint : null);

    // ---- ค่าความสูงที่บันทึกไว้กับแปลง ----
    //
    // ไฟล์แปลงรุ่นเก่า (สมัยเป็นระบบรถ) ไม่มีข้อมูลส่วนนี้ ต้องไม่พังและต้อง
    // ไม่แอบตั้งความสูงเป็น 0 ให้ — ปล่อยให้ใช้ค่าที่ผู้ใช้ตั้งไว้ในหน้าจอต่อไป
    const alt = data.altitude;
    if (alt && typeof alt === 'object') {
      if (Number.isFinite(Number(alt.cruiseAlt))) setCruiseAlt(Number(alt.cruiseAlt));
      if (Number.isFinite(Number(alt.endAlt))) setEndAlt(Number(alt.endAlt));
      if (Number.isFinite(Number(alt.takeoffAlt))) setTakeoffAlt(Number(alt.takeoffAlt));
      if (typeof alt.mode === 'string') setAltMode(alt.mode);
      if (typeof alt.frame === 'string') setAltFrameId(alt.frame);
      if (typeof alt.endAction === 'string') setEndAction(alt.endAction);
      if (typeof alt.autoTakeoff === 'boolean') setAutoTakeoff(alt.autoTakeoff);
      if (Number.isFinite(Number(alt.returnAlt))) setReturnAlt(Number(alt.returnAlt));
      if (Number.isFinite(Number(alt.stationHoverAlt))) setStationHoverAlt(Number(alt.stationHoverAlt));
      if (Number.isFinite(Number(alt.stationHoverSec))) setStationHoverSec(Number(alt.stationHoverSec));
      setAltOverrides(alt.overrides && typeof alt.overrides === 'object' ? alt.overrides : {});
    } else {
      setAltOverrides({});
    }
  }, []);

  /** ค่าความสูงทั้งชุด สำหรับบันทึกลงไฟล์แปลง */
  const altitudePayload = useCallback(() => ({
    mode: altMode,
    cruiseAlt: Number(cruiseAlt),
    endAlt: Number(endAlt),
    takeoffAlt: Number(takeoffAlt),
    autoTakeoff,
    endAction,
    frame: altFrameId,
    overrides: altOverrides,
    returnAlt: Number(returnAlt),
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
  }), [altMode, cruiseAlt, endAlt, takeoffAlt, autoTakeoff, endAction, altFrameId,
    altOverrides, returnAlt, stationHoverAlt, stationHoverSec]);

  return {
    // รูปทรง
    savedLine, setSavedLine,
    savedPolygon, setSavedPolygon,
    obstacles, setObstacles,
    // ค่าตั้งการกวาด
    sweepSpacing, setSweepSpacing,
    effectiveSpacing,
    sweepAngle, setSweepAngle,
    sweepDirection, setSweepDirection,
    sweepStartH, setSweepStartH,
    sweepStartV, setSweepStartV,
    // ความสูง
    altMode, setAltMode,
    cruiseAlt, setCruiseAlt,
    endAlt, setEndAlt,
    takeoffAlt, setTakeoffAlt,
    autoTakeoff, setAutoTakeoff,
    endAction, setEndAction,
    altFrameId, setAltFrameId,
    altFrame,
    altitudes,
    altOverrides, altOverrideList, setPointAlt, clearPointAltByKey, clearPointAlts,
    altCheck,
    altStats,
    altitudePayload,
    missionSpeed, setMissionSpeed,
    // เส้นทางกลับฐาน + จุดลงจอด
    returnPath, setReturnPath,
    stationPoint, setStationPoint,
    returnAlt, setReturnAlt,
    stationHoverAlt, setStationHoverAlt,
    stationHoverSec, setStationHoverSec,
    returnCheck, returnStats, missionEnd,
    // งานสำรวจ
    surveyMode, setSurveyMode,
    cameraId, setCameraId,
    camera,
    sideOverlap, setSideOverlap,
    frontOverlap, setFrontOverlap,
    camTrigger, setCamTrigger,
    survey,
    // โหมด Mission Planner
    mpCompat, setMpCompat,
    simplifyTolerance, setSimplifyTolerance,
    minLegLength, setMinLegLength,
    // รัศมีถึงจุด (WPNAV_RADIUS) หน่วยเมตร
    vehicleWpRadius, setVehicleWpRadius,
    effectiveWpRadius,
    obstacleClearance, setObstacleClearance,
    smoothCorners, setSmoothCorners,
    cornerRadius, setCornerRadius,
    cornerMinRadius, setCornerMinRadius,
    cornerRadiusM: cornerR,
    cornerMinRadiusM: cornerMinR,
    cornerTurns,
    clearanceM,
    writeWpRadius, setWriteWpRadius,
    wpRadiusOverride, setWpRadiusOverride,
    // ผลลัพธ์
    rawWaypoints, setRawWaypoints: setWaypointsDirect,
    generateWarnings,
    uploadPlan,
    missionStats, setMissionStats,
    isGenerating,
    // การกระทำ
    generate,
    buildItems,
    clearAll,
    loadPlan,
  };
}
