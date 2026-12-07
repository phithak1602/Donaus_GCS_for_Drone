// ==========================================
// หน้า "วางแผนการบิน" — แผนที่ + แผงเครื่องมือด้านขวา
//
// โครงหน้ามาจาก <WorkArea> ซึ่งใช้ร่วมกับหน้าสถานะ จึงได้พฤติกรรมเดียวกัน
// ทั้งการพับแผงบนเดสก์ท็อป และแผ่นเลื่อนสามระดับบนมือถือ
// ==========================================
import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, Polygon, Polyline } from 'react-leaflet';
import * as turf from '@turf/turf';
import {
  AlertTriangle, CheckCircle, MapPin, Navigation, PenTool, Route, Trash2, Map as MapIcon,
} from 'lucide-react';

import { DEFAULT_CENTER, DRONE_DEFAULTS, MAX_MISSION_ITEMS } from '../config';
import * as api from '../lib/api';
import { applyOffset, removeOffset } from '../lib/geo';
import {
  downloadTextFile, itemsToPlan, parseMissionText,
  writeMissionFile, writeWaypointsFile,
} from '../lib/missionFormat';

import { dotIcon, getSimDroneIcon, stationIcon } from '../components/map/icons';
import { MapEvents, MapInvalidator, MapMouseTracker, MapWarper, CenterMapButton, WarpMarker } from '../components/map/MapControls';
import { MissionPath, DroneMarker, SatelliteTiles } from '../components/map/layers';
import { ShapeEditor } from '../components/map/ShapeEditor';
import { DrawGuides, draftSummary } from '../components/map/DrawGuides';

import MapToolbar from '../components/map/MapToolbar';
import PathSettingsSection from '../components/planner/PathSettingsSection';
import AltitudeSection from '../components/planner/AltitudeSection';
import ReturnPathSection from '../components/planner/ReturnPathSection';
import MissionPlannerSection from '../components/planner/MissionPlannerSection';
import { MissionInfoSection, SimulationSection } from '../components/planner/MissionInfoSection';
import TextRouteSection from '../components/planner/TextRouteSection';
import CollapsibleSection from '../components/common/CollapsibleSection';
import { LoadingOverlay } from '../components/common/Feedback';
import MissionManagerModal from '../components/modals/MissionManagerModal';
import WorkArea from '../components/layout/WorkArea';

import { useSimulation } from '../hooks/useSimulation';
import { buildSimRoute, simGroundAlt, SIM_PHASES } from '../lib/simRoute';
import { useShapeDrawing } from '../hooks/useShapeDrawing';
import { SHARP_TURN_DEG } from '../hooks/useMissionPlan';

export function PlannerPage({
  plan, telemetry, pixhawkConnected, mapOffset, setMapOffset, board, profile,
}) {
  const draw = useShapeDrawing(plan);

  /**
   * ตำแหน่ง HOME ที่จะใช้เป็น seq 0
   * ลำดับความสำคัญ: HOME จริงจากบอร์ด -> ตำแหน่งโดรนปัจจุบัน -> ไม่รู้
   *
   * ต้องเป็นค่าตัวเดียวกับที่การจำลองใช้ ไม่งั้นจุดบินขึ้นกับจุดที่ RTL
   * พากลับจะคนละที่กันระหว่าง "ที่เห็นในจอ" กับ "ที่อัปโหลดขึ้นบอร์ด"
   */
  const homeLL = useMemo(() => {
    if (telemetry.home?.lat) return [telemetry.home.lat, telemetry.home.lng];
    if (telemetry.lat && telemetry.lng) return [telemetry.lat, telemetry.lng];
    return null;
  }, [telemetry.home?.lat, telemetry.home?.lng, telemetry.lat, telemetry.lng]);

  /** ระดับพื้นในหน่วยเดียวกับความสูงของแผน (0 ทุกเฟรมยกเว้น AMSL) */
  const simGround = useMemo(
    () => simGroundAlt(plan.altFrameId, telemetry.home?.alt),
    [plan.altFrameId, telemetry.home?.alt]
  );

  /*
    เส้นทางสำหรับการจำลอง = ภารกิจทั้งก้อน ไม่ใช่แค่ waypoint

    ของเดิมส่ง plan.rawWaypoints เข้าไปตรง ๆ ซึ่งจบที่จุดสุดท้ายของภารกิจ
    ทำให้ดูขากลับไม่ได้เลย ทั้งที่ขากลับเป็นช่วงเดียวที่ผู้ใช้วาดเส้นเองกับมือ
    และเป็นช่วงที่อยากตรวจที่สุดว่าโดรนจะเดินตามเส้นนั้นจริงไหม

    ใช้ uploadPlan.points (ชุดเดียวกับที่ส่งขึ้นบอร์ดจริง) ไม่ใช่ rawWaypoints
    เพื่อให้สิ่งที่เห็นตรงกับสิ่งที่โดรนจะได้รับจริงหลังตัวลดจุดทำงานแล้ว
  */
  const simRoute = useMemo(() => buildSimRoute({
    points: plan.uploadPlan.points,
    altitudes: plan.altitudes,
    autoTakeoff: plan.autoTakeoff,
    takeoffAlt: plan.takeoffAlt,
    endAction: plan.endAction,
    returnPath: plan.returnPath,
    returnAlt: plan.returnAlt,
    station: plan.stationPoint,
    stationHoverAlt: plan.stationHoverAlt,
    stationHoverSec: plan.stationHoverSec,
    home: homeLL,
    rtlAlt: profile?.rtlAlt ?? 15,
    /*
      เฟรม AMSL: พื้นอยู่ที่ความสูงของ HOME ไม่ใช่ 0

      ของเดิมใส่ 0 ให้ทุกเฟรม พอเลือก "จากระดับน้ำทะเล" ตัวจำลองจะไต่ขึ้นจาก
      ระดับน้ำทะเลแล้วร่วงกลับไปที่ระดับน้ำทะเลตอนจบ — ถ้าพื้นสูง
      ราว 340 เมตร การจำลองจึงแสดงโดรนอยู่ใต้ดินและใช้เวลาลงจอดนานเป็นสิบนาที
    */
    groundAlt: simGround,
  }), [plan.uploadPlan.points, plan.altitudes, plan.autoTakeoff, plan.takeoffAlt,
    plan.endAction, plan.returnPath, plan.returnAlt, plan.stationPoint,
    plan.stationHoverAlt, plan.stationHoverSec, homeLL, profile?.rtlAlt, simGround]);

  const sim = useSimulation(simRoute, simGround);

  const [cursorPos, setCursorPos] = useState(null);
  const [warpLat, setWarpLat] = useState('');
  const [warpLng, setWarpLng] = useState('');
  const [warpTarget, setWarpTarget] = useState(null);

  const [showMissionManager, setShowMissionManager] = useState(false);
  const [serverMissions, setServerMissions] = useState([]);
  const [guideData, setGuideData] = useState({});
  const [checkedGuides, setCheckedGuides] = useState([]);

  const [downloadedWaypoints, setDownloadedWaypoints] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const currentOffset = mapOffset;

  // ---- โหลดรายชื่อแผนบินจากเซิร์ฟเวอร์ ----
  const fetchServerMissions = async () => {
    try {
      const data = await api.listMissions();
      if (data.status === 'success') setServerMissions(data.missions);
    } catch (e) {
      console.error(e);
    }
  };
  useEffect(() => {
    fetchServerMissions();
  }, []);

  /**
   * อ่าน WPNAV_RADIUS จากบอร์ดเมื่อเชื่อมต่อ (เหมือนที่ Mission Planner ทำ)
   *
   * flightProfile แปลงจากเซนติเมตรเป็นเมตรให้แล้ว จึงเอามาใช้ตรง ๆ ได้
   * ห้ามอ่านค่าดิบมาใช้เอง ไม่งั้นจะได้รัศมี 200 เมตรแทนที่จะเป็น 2 เมตร
   */
  useEffect(() => {
    if (!pixhawkConnected) {
      plan.setVehicleWpRadius(null);
      return;
    }
    if (profile?.wpRadius > 0) plan.setVehicleWpRadius(profile.wpRadius);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixhawkConnected, profile?.wpRadius]);

  // ---- คำนวณเส้นทางใหม่อัตโนมัติเมื่อปรับองศา ----
  useEffect(() => {
    if (plan.rawWaypoints.length === 0 || plan.savedPolygon.length < 3) return undefined;
    const timer = setTimeout(plan.generate, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.sweepAngle]);

  // ---- ดึงเส้นทางที่ดาวน์โหลดจากโดรนเมื่อเสร็จ ----
  const missionType = telemetry?.missionProgress?.type;
  const prevTypeRef = React.useRef(null);
  useEffect(() => {
    if (prevTypeRef.current === 'download' && !missionType) {
      api
        .getDownloadedMission()
        .then((data) => {
          if (data.waypoints?.length) setDownloadedWaypoints(data.waypoints.map((wp) => [wp.lat, wp.lng]));
        })
        .catch((e) => console.error('Failed to fetch downloaded waypoints:', e));
    }
    prevTypeRef.current = missionType;
  }, [missionType]);

  // ---- หมุด waypoint ----
  const updateWaypoint = (idx, e) => {
    const real = removeOffset(e.target.getLatLng(), currentOffset);
    const next = [...plan.rawWaypoints];
    next[idx] = [real.lat, real.lng];
    plan.setRawWaypoints(next);
  };
  const deleteWaypoint = (idx) => plan.setRawWaypoints(plan.rawWaypoints.filter((_, i) => i !== idx));

  /**
   * กดหมุดเพื่อตั้งความสูงเฉพาะจุด
   *
   * มีเฉพาะโหมด "กำหนดรายจุดเอง" เพราะถ้าเปิดไว้ตลอด การกดหมุดโดยบังเอิญ
   * ระหว่างลากจะเด้ง prompt ขึ้นมากวนตลอดเวลา
   */
  const editPointAlt = (idx) => {
    if (plan.altMode !== 'manual') return;
    const current = plan.altitudes[idx];
    const input = window.prompt(
      `ความสูงของจุดที่ ${idx + 1} (เมตร)\n\nเว้นว่างเพื่อใช้ค่ากลาง ${plan.cruiseAlt} ม.`,
      current != null ? String(current) : ''
    );
    if (input === null) return;
    plan.setPointAlt(idx, input.trim() === '' ? null : Number(input));
  };

  /**
   * ตำแหน่ง HOME ที่จะใช้เป็น seq 0
   * ลำดับความสำคัญ: HOME จริงจากบอร์ด -> ตำแหน่งโดรนปัจจุบัน -> จุดแรกของเส้นทาง
   */
  // ใช้ homeLL ตัวเดียวกับที่การจำลองใช้ แล้วเติมความสูงจากบอร์ดถ้ามี
  const resolveHome = () => (homeLL
    ? { lat: homeLL[0], lng: homeLL[1], alt: telemetry.home?.alt ?? 0 }
    : null);

  // ---- อัปโหลด / ดาวน์โหลดภารกิจ ----
  const handleUpload = async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    const points = plan.uploadPlan.points;
    if (points.length === 0) return alert('กรุณาสร้างเส้นทางก่อนอัปโหลด!');

    /**
     * ด่านแรกและสำคัญที่สุดของโดรน: ความสูง
     *
     * ระบบเดิมเป็นรถ ความสูงผิดไม่มีผลอะไร  ของโดรน จุดที่ความสูงเป็น 0
     * คือคำสั่งให้บินลงไปที่ระดับพื้น ซึ่งจบด้วยการชน  ด่านนี้จึงต้องมาก่อน
     * ด่านสิ่งกีดขวางทั้งหมด
     */
    if (plan.altCheck.errors.length > 0) {
      const ok = window.confirm(
        'อันตราย: ความสูงของภารกิจไม่ปลอดภัย\n\n'
        + plan.altCheck.errors.map((e) => `· ${e}`).join('\n')
        + '\n\nยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    /**
     * ด่านสอง: ใบพัดจะเฉี่ยวเขตห้ามบินไหม
     *
     * ด่านอื่นดูแต่เส้นทางของจุด GPS ซึ่งอยู่กลางลำ แต่ของที่ชนจริงคือปลายใบพัด
     */
    const veh = plan.uploadPlan.vehicle;
    if (veh && veh.bodyHits > 0) {
      const lines = ['คำเตือนความปลอดภัย: ตัวโดรนจะเฉี่ยวเขตห้ามบิน', ''];
      lines.push(`· มี ${veh.bodyHits} จุดที่ระยะห่างน้อยกว่ารัศมีตัวโดรนบวกค่าเผื่อ`);
      lines.push('', `ระยะเผื่อรอบเขตห้ามบินตอนนี้ ${plan.obstacleClearance} ม.`);
      lines.push('เพิ่มค่านี้แล้วกดคำนวณเส้นทางใหม่ก่อนจะปลอดภัยกว่ามาก', '');
      lines.push('ยืนยันอัปโหลดต่อไปหรือไม่?');
      if (!window.confirm(lines.join('\n'))) return;
    }

    /**
     * ด่านสาม: บอร์ดจะข้ามจุดแล้วบินชนไหม
     *
     * ต่างจากด่านล่างซึ่งดูเส้นทางที่เราวางไว้ ด่านนี้ดูเส้นทางที่บอร์ดบินจริง
     * หลังข้ามจุดที่ชิดกันกว่า WPNAV_RADIUS ซึ่งเป็นคนละเส้นกันได้
     */
    if (plan.uploadPlan.boardCrossings > plan.uploadPlan.crossings) {
      const ok = window.confirm(
        'คำเตือนความปลอดภัย\n\n'
        + `บอร์ดตั้ง WPNAV_RADIUS ไว้ ${plan.effectiveWpRadius} ม. ซึ่งกว้างกว่าระยะห่างของจุดที่วางไว้เพื่ออ้อมเขตห้ามบิน\n`
        + `บอร์ดจะข้ามจุดเหล่านั้นแล้วบินตัดผ่านเขตห้ามบิน ${plan.uploadPlan.boardCrossings} ช่วง\n\n`
        + 'แนะนำให้ลด WPNAV_RADIUS ในบอร์ด หรือเพิ่ม "ระยะเผื่อรอบเขตห้ามบิน" ก่อน\n\n'
        + 'ยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    // ด่านสุดท้าย: ถ้าเส้นทางยังตัดผ่านเขตห้ามบิน ต้องให้ผู้ใช้ยืนยันก่อนเสมอ
    if (plan.uploadPlan.crossings > 0) {
      const ok = window.confirm(
        'คำเตือนความปลอดภัย\n\n'
        + `เส้นทางนี้ยังตัดผ่านเขตห้ามบิน ${plan.uploadPlan.crossings} ช่วง\n`
        + `(ช่วงแรกอยู่ที่จุดที่ ${plan.uploadPlan.crossingIndex + 1})\n\n`
        + 'แนะนำให้ปรับรูปเขตห้ามบิน เพิ่ม "ระยะห่างแนวบิน" หรือเปลี่ยนองศาการกวาดก่อน\n\n'
        + 'ยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    /*
      ด่านเส้นทางกลับฐาน

      ถ้าเลือกโหมด "กลับตามเส้นทาง" แล้วยังไม่ได้ปักจุดลงจอด ระบบจะถอยไปใช้ RTL
      เงียบ ๆ ซึ่งคือพฤติกรรมที่ผู้ใช้เลือกโหมดนี้เพื่อ "หลีกเลี่ยง" พอดี
      ต้องบอกให้รู้ก่อน ไม่ใช่ปล่อยให้ไปเซอร์ไพรส์ตอนโดรนอยู่บนฟ้า
    */
    if (plan.returnCheck.errors.length > 0) {
      const ok = window.confirm(
        'เส้นทางกลับฐานยังไม่พร้อม\n\n'
        + plan.returnCheck.errors.join('\n')
        + '\n\nยืนยันอัปโหลดต่อไปหรือไม่?'
      );
      if (!ok) return;
    }

    const items = plan.buildItems(resolveHome());
    if (items.length > MAX_MISSION_ITEMS) {
      return alert(
        `ไม่สามารถอัปโหลดได้: จำนวนรายการ ${items.length} เกินหน่วยความจำของบอร์ด (${MAX_MISSION_ITEMS})\n\n`
        + 'วิธีแก้: เพิ่ม "ระยะห่างแนวบิน" หรือ "ระยะขาสั้นสุด" เพื่อลดจำนวนจุด'
      );
    }

    // ส่งรัศมีถึงจุดเฉพาะเมื่อผู้ใช้ติ๊กสั่งเขียนเท่านั้น (หน่วยเมตร — backend แปลงเป็น ซม. เอง)
    let wpRadius = null;
    if (plan.writeWpRadius) {
      const override = Number(plan.wpRadiusOverride);
      wpRadius = plan.wpRadiusOverride !== '' && override > 0 ? override : plan.effectiveWpRadius;
    }

    setIsUploading(true);
    try {
      const data = await api.uploadMission(items, {
        wpRadius,
        // ผู้ใช้ผ่านด่านความสูงฝั่งหน้าเว็บมาแล้ว บอกฝั่งเซิร์ฟเวอร์ไม่ให้ถามซ้ำ
        allowUnsafeAlt: plan.altCheck.errors.length > 0,
      });
      if (data.status !== 'success') {
        alert('คำสั่งอัปโหลดล้มเหลว: ' + data.message);
        return;
      }
      // เก็บแผนที่ใช้งานอยู่ไว้ให้หน้าสถานะแสดง
      await api
        .saveActiveWaypoint({
          name: 'active',
          savedPolygon: plan.savedPolygon,
          savedLine: plan.savedLine,
          obstacles: plan.obstacles,
          generatedWaypoints: plan.rawWaypoints,
          returnPath: plan.returnPath,
          stationPoint: plan.stationPoint,
          altitude: plan.altitudePayload(),
        })
        .catch((e) => console.error('Failed to save active waypoint', e));
    } catch (e) {
      alert('ไม่สามารถเชื่อมต่อ Backend ได้: ' + e.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownload = async () => {
    if (!pixhawkConnected) return alert('กรุณาเชื่อมต่อบอร์ดก่อน!');
    setIsDownloading(true);
    try {
      const data = await api.downloadMission();
      if (data.status !== 'success') alert('คำสั่งดาวน์โหลดล้มเหลว: ' + data.message);
    } catch (e) {
      alert('ไม่สามารถเชื่อมต่อ Backend ได้: ' + e.message);
    } finally {
      setIsDownloading(false);
    }
  };

  /** นำเส้นทางที่ดึงมาจากโดรน มาเป็นเส้นทางที่แก้ไขได้ในหน้าวางแผน */
  const handleUseDownloaded = () => {
    if (downloadedWaypoints.length === 0) return;
    plan.setRawWaypoints(downloadedWaypoints);
    setDownloadedWaypoints([]);
    alert(`นำเข้าเส้นทางจากโดรน ${downloadedWaypoints.length} จุด มาแก้ไขต่อได้แล้ว`);
  };

  // ---- นำเข้า / ส่งออกไฟล์รูปแบบ Mission Planner ----
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '');

  const exportItems = () => {
    if (plan.uploadPlan.points.length === 0) {
      alert('ไม่มีจุด Waypoint ให้ Export');
      return null;
    }
    return plan.buildItems(resolveHome());
  };

  const handleExportWaypoints = () => {
    const items = exportItems();
    if (items) downloadTextFile(`mission_${stamp()}.waypoints`, writeWaypointsFile(items));
  };

  const handleExportMission = () => {
    const items = exportItems();
    if (items) downloadTextFile(`mission_${stamp()}.mission`, writeMissionFile(items));
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const items = parseMissionText(file.name, evt.target.result);
        // แกะความสูงกลับมาด้วย ไม่ใช่เอาแค่พิกัด — ไฟล์ภารกิจโดรนที่ไม่มีความสูง
        // คือไฟล์ที่ใช้ไม่ได้ ต้องมานั่งตั้งใหม่ทุกจุด
        const imported = itemsToPlan(items);
        if (imported.points.length === 0) {
          alert('ไม่พบคำสั่ง NAV_WAYPOINT ในไฟล์นี้');
          return;
        }
        plan.setRawWaypoints(imported.points);
        plan.clearPointAlts();

        const notes = [`โหลดพิกัดสำเร็จ ${imported.points.length} จุด`];
        const uniq = [...new Set(imported.altitudes.map((a) => Math.round(a * 10) / 10))];
        if (uniq.length === 1) {
          plan.setAltMode('level');
          plan.setCruiseAlt(uniq[0]);
          notes.push(`ความสูง ${uniq[0]} ม. ทุกจุด`);
        } else if (uniq.length > 1) {
          // ความสูงต่างกันรายจุด — เก็บทุกจุดไว้เป็นค่าที่กำหนดเอง
          plan.setAltMode('manual');
          plan.setCruiseAlt(imported.altitudes[0]);
          imported.altitudes.forEach((a, i) => plan.setPointAlt(i, a));
          notes.push(`ความสูงต่างกัน ${uniq.length} ระดับ (${Math.min(...uniq)}–${Math.max(...uniq)} ม.)`);
        }
        if (imported.takeoffAlt != null) {
          plan.setAutoTakeoff(true);
          plan.setTakeoffAlt(imported.takeoffAlt);
          notes.push(`บินขึ้นถึง ${imported.takeoffAlt} ม.`);
        }
        if (imported.endAction) plan.setEndAction(imported.endAction);
        alert(notes.join('\n'));
      } catch (err) {
        alert('อ่านไฟล์ไม่สำเร็จ: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = null;
  };

  // ---- แผนบิน ----
  const planPayload = (name) => ({
    name,
    savedPolygon: plan.savedPolygon,
    savedLine: plan.savedLine,
    obstacles: plan.obstacles,
    generatedWaypoints: plan.rawWaypoints,
    returnPath: plan.returnPath,
    stationPoint: plan.stationPoint,
    altitude: plan.altitudePayload(),
  });

  const handleSaveServer = async (name) => {
    if (!name) return alert('กรุณาตั้งชื่อแผนบิน');
    const data = await api.saveMission(planPayload(name));
    if (data.status === 'success') {
      alert('บันทึกลงเซิร์ฟเวอร์เรียบร้อย!');
      fetchServerMissions();
    } else alert('Error: ' + data.message);
  };

  const handleSaveLocal = (name) => {
    if (!name) return alert('กรุณาตั้งชื่อแผนบิน');
    downloadTextFile(`${name}.json`, JSON.stringify(planPayload(name), null, 2));
  };

  const handleLoadServer = async (name) => {
    const data = await api.getMission(name);
    if (data.status === 'success') {
      plan.loadPlan(data.data);
      setShowMissionManager(false);
      alert('โหลดแผนบิน ' + name + ' เรียบร้อย!');
    }
  };

  const handleDeleteServer = async (name) => {
    if (!confirm(`คุณต้องการลบแผนบิน ${name} ใช่หรือไม่?`)) return;
    const data = await api.deleteMission(name);
    if (data.status === 'success') fetchServerMissions();
  };

  const handleLoadLocal = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        plan.loadPlan(JSON.parse(evt.target.result));
        setShowMissionManager(false);
        alert('โหลดแผนบินจากไฟล์เรียบร้อย!');
      } catch (err) {
        alert('รูปแบบไฟล์ไม่ถูกต้อง');
      }
    };
    reader.readAsText(file);
    e.target.value = null;
  };

  const toggleGuide = async (name) => {
    if (checkedGuides.includes(name)) {
      setCheckedGuides(checkedGuides.filter((m) => m !== name));
      return;
    }
    setCheckedGuides([...checkedGuides, name]);
    if (!guideData[name]) {
      const data = await api.getMission(name);
      if (data.status === 'success') setGuideData((prev) => ({ ...prev, [name]: data.data }));
    }
  };

  const draftPreview = useMemo(() => {
    if (!draw.isDrawing) return null;
    return draw.previewPoint ? [...draw.draftPoints, draw.previewPoint] : draw.draftPoints;
  }, [draw.isDrawing, draw.draftPoints, draw.previewPoint]);

  const selectShape = (shape) => (e) => {
    if (draw.toolMode !== 'edit') return;
    e.originalEvent?.stopPropagation();
    draw.setSelectedShape(shape);
  };

  /**
   * เส้นทางบนจอกับเส้นทางที่จะส่งขึ้นโดรน เป็นชุดเดียวกันไหม
   *
   * เท่ากันเมื่อปิดโหมด Mission Planner หรือเมื่อตัวลดจุดไม่ได้ตัดอะไรออกเลย
   * เทียบด้วยจำนวนจุดก็พอ เพราะตัวลดจุดทำได้อย่างเดียวคือ "ตัดออก" —
   * ไม่เคยย้ายหรือเพิ่มจุดที่ไม่ได้อยู่บนเส้นทางเดิม
   */
  const samePlanPoints = plan.uploadPlan.points.length === plan.rawWaypoints.length;

  /** ล้างรูปทรงและเส้นทางทั้งหมด แล้วเลิกเลือกรูปที่ค้างอยู่ */
  const onClearAll = () => {
    plan.clearAll();
    draw.setSelectedShape(null);
  };

  // ---- เลเยอร์ทั้งหมดที่อยู่ในแผนที่ ----
  const mapLayers = (
    <>
      <SatelliteTiles />
      <MapInvalidator />
      <MapEvents
        toolMode={draw.toolMode}
        isMapLocked={draw.isMapLocked}
        onMapMove={draw.handleMapMove}
        onMapClick={draw.handleMapClick}
        currentOffset={currentOffset}
      />
      <MapMouseTracker setCursorPos={setCursorPos} />
      <MapWarper target={warpTarget} setTarget={setWarpTarget} />
      {draw.toolMode === 'warp' && (
        <WarpMarker
          initialPos={[telemetry.lat || DEFAULT_CENTER[0], telemetry.lng || DEFAULT_CENTER[1]]}
          currentOffset={currentOffset}
          onOffsetChange={setMapOffset}
        />
      )}
      <CenterMapButton
        lat={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[0]}
        lng={applyOffset([telemetry.lat, telemetry.lng], currentOffset)[1]}
      />

      <DroneMarker telemetry={telemetry} currentOffset={currentOffset} />

      {/* แผนบินอ้างอิง — วาดจาง ๆ เป็นเส้นประ ไม่ให้แย่งสายตากับของที่กำลังทำ */}
      {checkedGuides.map((name) => {
        const d = guideData[name];
        if (!d) return null;
        return (
          <React.Fragment key={`guide-${name}`}>
            {d.savedPolygon?.length > 2 && (
              <Polygon positions={applyOffset(d.savedPolygon, currentOffset)} color="#94a3b8" fillColor="#cbd5e1" fillOpacity={0.15} weight={2} dashArray="5, 5" interactive={false} />
            )}
            {d.savedLine?.length > 1 && (
              <Polyline positions={applyOffset(d.savedLine, currentOffset)} color="#94a3b8" weight={2} dashArray="5, 5" interactive={false} />
            )}
            {d.obstacles?.map((obs, i) => (
              <Polygon key={`guide-obs-${name}-${i}`} positions={applyOffset(obs, currentOffset)} color="rgba(220,38,38,0.35)" fillColor="rgba(220,38,38,0.12)" weight={1} dashArray="5, 5" interactive={false} />
            ))}
            {d.generatedWaypoints?.length > 0 && (
              <Polyline positions={applyOffset(d.generatedWaypoints, currentOffset)} color="rgba(34,197,94,0.35)" weight={2} dashArray="4, 6" interactive={false} />
            )}
          </React.Fragment>
        );
      })}

      {/* รูปทรงที่บันทึกไว้ */}
      {plan.savedLine.length > 0 && (
        <Polyline
          ref={draw.selectedShape?.type === 'line' ? draw.selectedShapeRef : null}
          positions={applyOffset(plan.savedLine, currentOffset)}
          color="#16a34a"
          weight={4}
          eventHandlers={{ click: selectShape({ type: 'line', index: -1 }) }}
        />
      )}
      {plan.savedPolygon.length > 0 && (
        <Polygon
          ref={draw.selectedShape?.type === 'polygon' ? draw.selectedShapeRef : null}
          positions={applyOffset(plan.savedPolygon, currentOffset)}
          color="#16a34a"
          fillColor="#22c55e"
          fillOpacity={draw.selectedShape?.type === 'polygon' ? 0.28 : 0.12}
          weight={3}
          eventHandlers={{ click: selectShape({ type: 'polygon', index: -1 }) }}
        />
      )}
      {/*
        เส้นทางกลับฐาน + แท่นจอด

        วาดเป็นเส้นประยาว แยกจากเส้นทางภารกิจที่เป็นเส้นทึบ เพราะสองชุดนี้
        มักทับกันบางช่วง  ตอนนี้ทั้งคู่อยู่ในโทนเขียวเหมือนกัน (ทั้งคู่คือ
        "ที่ที่โดรนจะบินผ่าน") จึงต้องอาศัยลายเส้นเป็นตัวแยก ไม่ใช่สี
      */}
      {/*
        ขาแรกจากจุด END ของภารกิจ

        โดรนบินขานี้จริงเสมอ แต่ผู้ใช้ไม่ได้วาดมันเอง เพราะการวาดเริ่มนับจาก
        คลิกแรกบนแผนที่  ถ้าไม่วาดให้เห็น เส้นเขียวจะดูเหมือนลอยขึ้นมากลางอากาศ
        แล้วผู้ใช้จะไม่รู้ว่าโดรนไปถึงจุดเริ่มเส้นนั้นด้วยเส้นทางแบบไหน
      */}
      {plan.missionEnd && plan.returnPath.length > 0 && (
        <Polyline
          positions={applyOffset([plan.missionEnd, plan.returnPath[0]], currentOffset)}
          color="#4ade80"
          weight={3}
          dashArray="10, 6"
          opacity={0.75}
          interactive={false}
        />
      )}
      {plan.returnPath.length > 1 && (
        <Polyline
          ref={draw.selectedShape?.type === 'return' ? draw.selectedShapeRef : null}
          positions={applyOffset(plan.returnPath, currentOffset)}
          color="#4ade80"
          weight={3}
          dashArray="10, 6"
          eventHandlers={{ click: selectShape({ type: 'return', index: -1 }) }}
        />
      )}
      {plan.returnPath.map((pt, i) => (
        <Marker
          key={`ret-pt-${i}`}
          position={applyOffset(pt, currentOffset)}
          icon={dotIcon('#4ade80', 10, '#14532d')}
        />
      ))}
      {/* ช่วงสุดท้ายเข้าสถานี — เส้นประถี่ บอกว่าช่วงนี้ไม่ได้วาดเอง */}
      {plan.stationPoint && plan.returnPath.length > 0 && (
        <Polyline
          positions={applyOffset(
            [plan.returnPath[plan.returnPath.length - 1], plan.stationPoint],
            currentOffset
          )}
          color="#4ade80"
          weight={2}
          dashArray="3, 6"
          interactive={false}
        />
      )}
      {plan.stationPoint && (
        <Marker
          position={applyOffset(plan.stationPoint, currentOffset)}
          icon={stationIcon()}
          zIndexOffset={500}
        />
      )}

      {plan.obstacles.map((obs, i) => (
        <Polygon
          key={`obs-${i}`}
          ref={draw.selectedShape?.type === 'obstacle' && draw.selectedShape?.index === i ? draw.selectedShapeRef : null}
          positions={applyOffset(obs, currentOffset)}
          color="#dc2626"
          fillColor="#ef4444"
          fillOpacity={draw.selectedShape?.type === 'obstacle' && draw.selectedShape?.index === i ? 0.6 : 0.4}
          weight={2}
          eventHandlers={{ click: selectShape({ type: 'obstacle', index: i }) }}
        />
      ))}

      {/* ภารกิจที่ดึงมาจากโดรน */}
      {downloadedWaypoints.length > 0 && (
        <Polyline positions={applyOffset(downloadedWaypoints, currentOffset)} color="#dc2626" weight={3} dashArray="5, 10" />
      )}

      {draw.toolMode === 'edit' && (
        <ShapeEditor
          selectedShape={draw.selectedShape}
          savedPolygon={plan.savedPolygon}
          savedLine={plan.savedLine}
          obstacles={plan.obstacles}
          returnPath={plan.returnPath}
          handlersRef={draw.handlersRef}
          currentOffset={currentOffset}
        />
      )}

      {/* ระหว่างวาด */}
      {draw.isDrawing && (
        <>
          {draw.draftPoints.map((pt, idx) => (
            <Marker key={`draft-pt-${idx}`} position={applyOffset(pt, currentOffset)} icon={dotIcon('#ffffff', 12, '#334155')} />
          ))}
          {/* ส่งเกณฑ์มุมชันเข้าไป ป้ายมุมบนแผนที่จะไล่สีให้เห็นตั้งแต่ตอนวาด
              ว่าจุดไหนจะทำให้โดรนต้องชะลอจนเกือบหยุด */}
          <DrawGuides
            points={draw.draftPoints}
            preview={draw.previewPoint}
            currentOffset={currentOffset}
            turnLimitDeg={SHARP_TURN_DEG}
          />
          {draw.toolMode === 'line' && draftPreview?.length > 0 && (
            <Polyline positions={applyOffset(draftPreview, currentOffset)} color="#e2e8f0" dashArray="5, 10" weight={3} />
          )}
          {/* ยึดเส้นไว้ที่จุด END ตั้งแต่คลิกแรก จะได้เห็นทันทีว่าขาแรกวิ่งผ่านอะไร */}
          {draw.toolMode === 'return' && draftPreview?.length > 0 && (
            <Polyline
              positions={applyOffset(
                plan.missionEnd ? [plan.missionEnd, ...draftPreview] : draftPreview,
                currentOffset
              )}
              color="#4ade80"
              dashArray="10, 6"
              weight={3}
            />
          )}
          {((draw.toolMode === 'polygon' && draw.polygonType === 'polygon')
            || (draw.toolMode === 'obstacle' && draw.obstacleType === 'polygon'))
            && draftPreview?.length > 0 && (
              <Polygon
                positions={applyOffset(draftPreview, currentOffset)}
                color={draw.toolMode === 'obstacle' ? '#dc2626' : '#16a34a'}
                dashArray="5, 10"
                fillOpacity={0.2}
                weight={2}
              />
          )}
          {draw.previewShapeCoords && (
            <Polygon
              positions={applyOffset(draw.previewShapeCoords, currentOffset)}
              color={draw.toolMode === 'obstacle' ? '#dc2626' : '#16a34a'}
              dashArray="5, 10"
              fillColor={draw.toolMode === 'obstacle' ? '#ef4444' : '#22c55e'}
              fillOpacity={0.35}
              weight={2}
            />
          )}
        </>
      )}

      {/*
        เส้นทางที่คำนวณได้ + หมุดที่จะส่งให้โดรนจริง

        สองชุดนี้เป็นชุดเดียวกันเมื่อตัวลดจุดไม่ได้ตัดอะไรออกเลย
        ถ้าวาดทั้งสองชุดตลอดเวลา หมุดจะซ้อนกันสองชั้นทุกจุด — ป้ายความสูง
        ทับกันจนอ่านไม่ออก และแผนที่หนักขึ้นเท่าตัวโดยไม่ได้อะไรเพิ่ม
      */}
      {samePlanPoints ? (
        /* ตัวลดจุดไม่ได้ตัดอะไรออก — เส้นเดียวจบ ลากหมุดแก้ได้เลย */
        <MissionPath
          waypoints={plan.rawWaypoints}
          currentOffset={currentOffset}
          draggable
          onDrag={updateWaypoint}
          onDelete={deleteWaypoint}
          altitudes={plan.altitudes}
          minAlt={DRONE_DEFAULTS.minAlt}
          onPointClick={plan.altMode === 'manual' ? editPointAlt : undefined}
        />
      ) : (
        <>
          {/*
            เส้นก่อนลดจุด — อ้างอิงจาง ๆ แต่ยังเป็นเส้นที่ใช้แก้

            ของเดิมเส้นนี้เป็นเส้นเด่น (หนา มีหมุด มีลูกศร) ส่วนเส้นที่โดรน
            จะบินจริงกลับจาง  ผลคือตอนกดจำลอง หมุดวิ่งไม่ตรงกับเส้นที่เด่น
            ที่สุดบนจอ แล้วผู้ใช้สรุปว่าตัวจำลองพัง — ทั้งที่มันถูก

            สลับกันแล้ว: สิ่งที่โดรนจะทำจริงต้องเป็นสิ่งที่เห็นชัดที่สุด
            เส้นนี้เหลือไว้เป็นจุดเล็ก ๆ ให้ลากแก้ตำแหน่ง ไม่มีป้ายอะไร
            มาแย่งสายตา
          */}
          <MissionPath
            waypoints={plan.rawWaypoints}
            currentOffset={currentOffset}
            color="#94a3b8"
            weight={1.5}
            opacity={0.6}
            dashArray="4, 6"
            draggable
            onDrag={updateWaypoint}
            onDelete={deleteWaypoint}
            showArrows={false}
            showEndLabels={false}
            markerStyle="dot"
            markerLimit={220}
          />

          {/* เส้นที่โดรนจะได้รับจริง — เส้นหลักของหน้านี้ */}
          <MissionPath
            waypoints={plan.uploadPlan.points}
            currentOffset={currentOffset}
            weight={4}
            altitudes={plan.altitudes}
            minAlt={DRONE_DEFAULTS.minAlt}
            onPointClick={plan.altMode === 'manual' ? editPointAlt : undefined}
            markerLimit={220}
          />
        </>
      )}

      {/*
        เส้นทางที่การจำลองใช้จริง

        วาดจาง ๆ ทับเส้นทางปกติตอนกำลังจำลองเท่านั้น เพื่อให้เห็นว่าเส้นที่
        หมุดกำลังเดินตามคือเส้นไหน — รวมช่วงไต่ขึ้นกับช่วงกลับสถานีที่ไม่ได้
        อยู่ในเส้นทางภารกิจปกติ
      */}
      {sim.simPosition && simRoute.length > 1 && (
        <Polyline
          positions={applyOffset(simRoute.map((n) => [n.lat, n.lng]), currentOffset)}
          color="#ffffff"
          weight={1.5}
          opacity={0.45}
          dashArray="2, 6"
          interactive={false}
        />
      )}

      {/* โดรนจำลอง */}
      {sim.simPosition && (
        <>
          <Marker
            position={applyOffset(sim.simPosition, currentOffset)}
            icon={getSimDroneIcon(
              sim.simHeading,
              `${(SIM_PHASES[sim.simPhase] || {}).label || 'SIM'} · ${sim.simAltAgl.toFixed(0)} ม.`,
              (SIM_PHASES[sim.simPhase] || {}).color || '#2563eb'
            )}
            zIndexOffset={9999}
          />
          <Polyline
            positions={[
              sim.simPosition,
              (() => {
                const dest = turf.destination(turf.point([sim.simPosition[1], sim.simPosition[0]]), 5, sim.simHeading || 0, {
                  units: 'kilometers',
                });
                return [dest.geometry.coordinates[1], dest.geometry.coordinates[0]];
              })(),
            ]}
            color="#e11d48"
            dashArray="5, 10"
            weight={2}
          />
        </>
      )}
    </>
  );

  // ---- แผนที่กับของที่ลอยอยู่บนแผนที่ ----
  const mapContent = (
    <>
      {/* แถบเครื่องมือแผนที่ — มุมบนซ้าย ติดมือที่สุดสำหรับงานวาด */}
      <MapToolbar
        toolMode={draw.toolMode}
        setToolMode={draw.setToolMode}
        polygonType={draw.polygonType}
        setPolygonType={draw.setPolygonType}
        obstacleType={draw.obstacleType}
        setObstacleType={draw.setObstacleType}
        setIsMapLocked={draw.setIsMapLocked}
        selectedShape={draw.selectedShape}
        setSelectedShape={draw.setSelectedShape}
        onDeleteShape={draw.deleteSelectedShape}
        onResetOffset={() => setMapOffset({ dLat: 0, dLng: 0 })}
      />

      {/* แถบพิกัด — ย้ายลงมุมล่างซ้าย ไม่แย่งที่กับแถบเครื่องมืออีก */}
      <div className="coord-bar">
        <MapPin size={12} color="var(--accent-primary)" />
        <div className="coord-text">
          {cursorPos ? `${cursorPos.lat.toFixed(6)}, ${cursorPos.lng.toFixed(6)}` : '---, ---'}
        </div>
        <div className="coord-warp">
          <input
            type="number" placeholder="Lat" value={warpLat} onChange={(e) => setWarpLat(e.target.value)}
            className="coord-input" aria-label="ละติจูดที่จะไป"
          />
          <input
            type="number" placeholder="Lng" value={warpLng} onChange={(e) => setWarpLng(e.target.value)}
            className="coord-input" aria-label="ลองจิจูดที่จะไป"
          />
          <button
            className="coord-go"
            onClick={() => {
              const lat = parseFloat(warpLat);
              const lng = parseFloat(warpLng);
              if (!Number.isNaN(lat) && !Number.isNaN(lng)) setWarpTarget({ lat, lng });
            }}
            title="ไปยังพิกัดนี้"
          >
            <Navigation size={14} />
          </button>
        </div>
      </div>

      <MapContainer key="planner-map" center={DEFAULT_CENTER} zoom={18} style={{ width: '100%', height: '100%' }} zoomControl={false}>
        {mapLayers}
      </MapContainer>
    </>
  );

  /*
    ---- ปุ่มที่ตรึงไว้ท้ายแผง ----

    สองปุ่มนี้คือเป้าหมายของทั้งหน้า จึงต้องกดได้โดยไม่ต้องเลื่อนหา
    ของเดิมปุ่ม "ส่งขึ้นโดรน" อยู่ในแผงพับได้อันที่ 5 จากบน ต้องเลื่อนลงไป
    ทุกครั้ง และถ้าแผงนั้นพับอยู่ก็มองไม่เห็นเลยว่ามีปุ่มนี้
  */
  const altBlocked = plan.altCheck.errors.length > 0;

  /*
    แถบท้ายแผงเหลือไว้เฉพาะตอนกำลังวาด

    ของเดิมตรึงปุ่ม "คำนวณเส้นทางบิน" กับ "ส่งขึ้นโดรน" ไว้ท้ายแผงตลอดเวลา
    แต่ปุ่มทั้งสองมีอยู่ในแผงอยู่แล้ว — คำนวณอยู่ใน "ตั้งค่าเส้นทางบิน"
    ส่งขึ้นโดรนอยู่ใน "จัดการภารกิจ"  การมีสองที่ทำให้แผงเตี้ยลงโดยไม่ได้
    อะไรเพิ่ม และผู้ใช้ต้องเดาว่าปุ่มสองอันที่ชื่อเหมือนกันต่างกันตรงไหน

    ส่วนตอนกำลังวาดยังต้องมี เพราะปุ่ม "ยืนยัน / จบการวาด" ไม่มีที่อื่นเลย
    และเป็นปุ่มที่ต้องกดได้ทันทีโดยไม่ต้องเลื่อนหา
  */
  const panelFooter = draw.isDrawing ? (
    <>
      <button className="donaus-btn primary block lg" onClick={draw.finishDrawing}>
        <CheckCircle size={18} /> ยืนยัน / จบการวาด
      </button>
      <button className="donaus-btn danger-soft block" onClick={draw.cancelDraft}>
        <Trash2 size={16} /> ยกเลิกการวาด
      </button>
    </>
  ) : null;

  return (
    <>
      <WorkArea
        map={mapContent}
        title="วางแผนการบิน"
        icon={<Route size={15} />}
        summary={plan.rawWaypoints.length > 0
          ? `${plan.rawWaypoints.length} จุด · ${plan.cruiseAlt} ม.`
          : 'ยังไม่มีเส้นทาง'}
        footer={panelFooter}
        storageKey="panel.planner"
      >
        {draw.isDrawing ? (
          /* ---- โหมดกำลังวาด: เหลือแต่ตัวเลขสด ๆ ไม่ให้อย่างอื่นมากวนสายตา ---- */
          <div
            className="panel-card"
            style={{ borderColor: 'var(--accent-yellow-line)', background: 'var(--accent-yellow-soft)' }}
          >
            <div className="card-title" style={{ color: 'var(--accent-yellow)' }}>
              <PenTool size={14} /> กำลังวาด
            </div>
            <p className="field-hint" style={{ marginTop: 0, marginBottom: 'var(--sp-3)' }}>
              {draw.toolMode === 'obstacle' && (draw.obstacleType === 'circle' || draw.obstacleType === 'rectangle')
                ? 'คลิก 2 จุดบนแผนที่เพื่อสร้างรูปทรง'
                : draw.toolMode === 'return'
                  ? 'คลิกไล่จากจุดสุดท้ายของภารกิจกลับมาทางสถานี แล้วกดยืนยัน'
                  : 'คลิกบนแผนที่ไปเรื่อย ๆ เพื่อกำหนดจุดยอด'}
            </p>

            {(() => {
              const sum = draftSummary(draw.draftPoints, draw.previewPoint, SHARP_TURN_DEG);
              if (sum.count < 2) return null;
              return (
                <>
                  <div className="stat-rows" style={{ marginBottom: 'var(--sp-2)' }}>
                    <DraftRow k="จำนวนจุด" v={`${sum.count} จุด`} />
                    <DraftRow k="ระยะรวม" v={`${sum.total.toFixed(1)} ม.`} />
                    <DraftRow k="ช่วงล่าสุด" v={`${sum.lastLeg.toFixed(1)} ม.`} />
                    {sum.gap !== null && <DraftRow k="ห่างจากแนวก่อนหน้า" v={`${sum.gap.toFixed(2)} ม.`} />}
                    {sum.sharpest !== null && <DraftRow k="มุมหักชันสุด" v={`${sum.sharpest.toFixed(0)}°`} />}
                  </div>
                  {sum.overLimit > 0 && (
                    <div className="alert-box warn" style={{ marginBottom: 0 }}>
                      <AlertTriangle size={13} />
                      <span>
                        มี {sum.overLimit} มุมที่ชันเกิน {SHARP_TURN_DEG}° — โดรนจะชะลอจนเกือบหยุด
                        ตรงจุดพวกนี้ ทำให้เวลาบินและแบตที่ใช้เพิ่มขึ้น
                      </span>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        ) : (
          /*
            ---- ลำดับของแผง = ลำดับที่ต้องทำจริง ----

            ของเดิมเรียงตามลำดับที่เขียนโค้ด ผู้ใช้เปิดมาเจอ "ตั้งค่าเส้นทาง"
            ก่อนที่จะรู้ว่าต้องวาดพื้นที่ก่อน และ "ความสูง" ซึ่งเป็นค่าที่
            อันตรายที่สุดของโดรนอยู่กลาง ๆ ไม่มีอะไรบอกว่าสำคัญกว่าอย่างอื่น

            ตอนนี้ไล่เป็นขั้น 1-2-3 ตามงานจริง แล้วแยกของที่ใช้นาน ๆ ครั้ง
            ไปไว้กลุ่ม "เครื่องมือเพิ่มเติม" ท้ายสุด
          */
          <>
            <div className="panel-group-label">ขั้นตอนการวางแผน</div>

            <AltitudeSection plan={plan} profile={profile} step="1" />

            <PathSettingsSection
              plan={plan}
              step="2"
              showSweepOptions={draw.toolMode === 'polygon' || draw.toolMode === 'obstacle' || plan.savedPolygon.length > 0}
              onGenerate={plan.generate}
              onClear={onClearAll}
              onOpenMissionManager={() => {
                fetchServerMissions();
                setShowMissionManager(true);
              }}
            />

            {/* ขั้นที่ 3 — ปิดท้ายภารกิจ  ต้องอยู่ก่อน "สรุปภารกิจ" เพราะเป็นสิ่งที่
                ยังต้องตั้งค่า ไม่ใช่ผลลัพธ์ที่อ่านเฉย ๆ */}
            <ReturnPathSection
              plan={plan}
              toolMode={draw.toolMode}
              onPickTool={(mode) => {
                // ต้องล็อกแผนที่ด้วย ไม่งั้นคลิกวางจุดแล้วแผนที่เลื่อนตามนิ้ว
                draw.setSelectedShape(null);
                draw.setToolMode(mode);
                draw.setIsMapLocked(true);
              }}
              step="3"
            />

            {plan.rawWaypoints.length > 0 && (
              <MissionInfoSection
                step="4"
                waypointCount={plan.rawWaypoints.length}
                missionStats={plan.missionStats}
                hasPolygon={plan.savedPolygon.length >= 3}
                hasDownloaded={downloadedWaypoints.length > 0}
                onClearDownloaded={() => setDownloadedWaypoints([])}
                points={plan.uploadPlan.points}
                board={board}
                warnings={plan.generateWarnings}
                plan={plan}
              />
            )}

            <div className="panel-group-label">เครื่องมือเพิ่มเติม</div>

            {/* ต้องแสดงเสมอ ไม่งั้นปุ่ม "ดึงภารกิจจากโดรน" จะกดไม่ได้
                ตอนที่ยังไม่มีเส้นทางในเครื่อง ซึ่งเป็นตอนที่ต้องใช้มากที่สุด */}
            <MissionPlannerSection
              plan={plan}
              rawCount={plan.rawWaypoints.length}
              onUpload={handleUpload}
              onDownload={handleDownload}
              onUseDownloaded={handleUseDownloaded}
              onExportWaypoints={handleExportWaypoints}
              onExportMission={handleExportMission}
              onImportFile={handleImportFile}
              isUploading={isUploading}
              altBlocked={altBlocked}
              isDownloading={isDownloading}
              pixhawkConnected={pixhawkConnected}
              downloadedCount={downloadedWaypoints.length}
            />

            {plan.savedPolygon.length >= 3 && <TextRouteSection plan={plan} />}

            {plan.rawWaypoints.length > 0 && (
              <SimulationSection sim={sim} route={simRoute} altFrameId={plan.altFrameId} />
            )}

            {serverMissions.length > 0 && (
              <CollapsibleSection
                id="guides"
                title="แผนบินอ้างอิง"
                icon={<MapIcon size={15} />}
                accent="var(--text-secondary)"
                summary={checkedGuides.length > 0 ? `เปิดอยู่ ${checkedGuides.length}` : `${serverMissions.length} แผน`}
              >
                <div className="guide-list hide-scrollbar">
                  {serverMissions.map((name) => (
                    <label key={`guide-plot-${name}`} className={`guide-item${checkedGuides.includes(name) ? ' is-on' : ''}`}>
                      <input type="checkbox" checked={checkedGuides.includes(name)} onChange={() => toggleGuide(name)} />
                      {name}
                    </label>
                  ))}
                </div>
              </CollapsibleSection>
            )}
          </>
        )}
      </WorkArea>

      <MissionManagerModal
        open={showMissionManager}
        onClose={() => setShowMissionManager(false)}
        serverMissions={serverMissions}
        onLoadServer={handleLoadServer}
        onDeleteServer={handleDeleteServer}
        onSaveServer={handleSaveServer}
        onSaveLocal={handleSaveLocal}
        onLoadLocal={handleLoadLocal}
      />

      <LoadingOverlay
        show={plan.isGenerating}
        title="กำลังประมวลผลเส้นทางบิน..."
        detail="ระบบกำลังคำนวณระยะทางและการหลบหลีกเขตห้ามบิน โปรดรอสักครู่"
      />
    </>
  );
}

const DraftRow = ({ k, v }) => (
  <div className="stat-row">
    <span className="lbl">{k}</span>
    <span className="val">{v}</span>
  </div>
);

export default PlannerPage;
