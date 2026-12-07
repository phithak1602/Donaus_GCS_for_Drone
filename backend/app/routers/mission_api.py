"""อัปโหลด / ดาวน์โหลดภารกิจ"""
from fastapi import APIRouter

from .. import mission, state
from ..config import (
    MAV_CMD_NAV_LAND,
    MAV_CMD_NAV_LOITER_TIME,
    MAV_CMD_NAV_PAYLOAD_PLACE,
    MAV_CMD_NAV_RETURN_TO_LAUNCH,
    MAV_CMD_NAV_TAKEOFF,
    MAV_CMD_NAV_WAYPOINT,
    MAV_FRAME_GLOBAL_RELATIVE_ALT,
    MAV_FRAME_GLOBAL_TERRAIN_ALT,
    MAX_LEGAL_ALT_M,
    MAX_MISSION_ITEMS,
)
from ..models import MissionUploadRequest

router = APIRouter(prefix="/api/pixhawk/mission", tags=["mission"])


def _dump(item):
    return item.model_dump() if hasattr(item, "model_dump") else item.dict()


# เฟรมที่ความสูงนับจาก "พื้น" ไม่ใช่จากระดับน้ำทะเล
_RELATIVE_FRAMES = (MAV_FRAME_GLOBAL_RELATIVE_ALT, MAV_FRAME_GLOBAL_TERRAIN_ALT)

# คำสั่งที่ความสูงของมันคือ "ให้โดรนไปอยู่ที่ระดับนี้" จึงต้องผ่านด่านความสูง
#
# NAV_LOITER_TIME อยู่ในนี้ด้วยเพราะภารกิจส่งของใช้มันเป็นตัวพาโดรนลงมาที่
# ความสูงปล่อยของ ซึ่งเป็นความสูงที่ต่ำที่สุดของภารกิจทั้งก้อน
_ALT_COMMANDS = (
    MAV_CMD_NAV_WAYPOINT,
    MAV_CMD_NAV_TAKEOFF,
    MAV_CMD_NAV_LOITER_TIME,
    MAV_CMD_NAV_PAYLOAD_PLACE,
)


def check_altitudes(items):
    """ด่านความปลอดภัยของภารกิจโดรน — คืนข้อความเตือน (ว่าง = ผ่าน)

    ทำไมต้องตรวจฝั่งเซิร์ฟเวอร์ด้วย
    ------------------------------
    หน้าเว็บตรวจให้แล้วชั้นหนึ่ง แต่ /api/pixhawk/mission/upload เปิดให้เรียก
    ตรงได้ (สคริปต์ หรือไฟล์ .waypoints ที่นำเข้ามาจากที่อื่น) ภารกิจโดรนที่
    ความสูงเป็น 0 ไม่ได้แค่ทำงานผิด — มันคือคำสั่งให้บินลงไปที่ระดับพื้น
    ซึ่งจบด้วยการชน  ของเดิมเป็นระบบรถ ความสูงเป็น 0 ได้ตามปกติจึงไม่มีด่านนี้
    """
    problems = []
    grounded = False    # รายการก่อนหน้าสั่งให้ลงจอด -> ตอนนี้โดรนอยู่ที่พื้น

    for i, it in enumerate(items):
        cmd = getattr(it, "command", MAV_CMD_NAV_WAYPOINT)
        frame = getattr(it, "frame", MAV_FRAME_GLOBAL_RELATIVE_ALT)
        alt = getattr(it, "alt", 0.0)
        seq = getattr(it, "seq", i)

        # HOME (seq 0), ลงจอด และกลับฐาน ไม่ต้องมีความสูง
        if seq == 0:
            continue
        if cmd == MAV_CMD_NAV_RETURN_TO_LAUNCH:
            continue
        if cmd == MAV_CMD_NAV_LAND:
            # ตั้ง grounded เฉพาะ LAND ไม่ใช่ RTL
            #
            # RTL ก็พาโดรนลงพื้นเหมือนกัน แต่มันคือคำสั่ง "จบภารกิจ" —
            # รายการที่อยู่ถัดจาก RTL ไม่เคยถูกทำงาน จึงไม่มีเหตุให้ยกเว้น
            # ความสูง 0 ของรายการหลังจากนั้น  ถ้ายกเว้นให้ ภารกิจที่มี RTL
            # อยู่กลางลิสต์จะทำให้ทุกจุดที่เหลือรอดด่านไปหมด
            grounded = True
            continue
        if cmd not in _ALT_COMMANDS:
            continue    # คำสั่ง DO_* ไม่ได้พาโดรนไปไหน ความสูงของมันไม่มีความหมาย

        # ลอยรอที่ความสูง 0 หลัง LAND = "รออยู่ที่พื้น" ซึ่งถูกต้อง
        # ภารกิจส่งของแบบลงจอดที่จุดส่งใช้ท่านี้เพื่อรอให้คนมาหยิบของ
        if cmd == MAV_CMD_NAV_LOITER_TIME and grounded and alt <= 0:
            continue
        if cmd == MAV_CMD_NAV_TAKEOFF:
            grounded = False
        if frame not in _RELATIVE_FRAMES:
            continue    # ความสูงเทียบระดับน้ำทะเล ตัดสินแทนผู้ใช้ไม่ได้

        if alt <= 0:
            problems.append(f"จุดที่ {seq} ตั้งความสูงไว้ {alt:g} ม. ซึ่งเท่ากับสั่งให้บินลงพื้น")
        elif alt > MAX_LEGAL_ALT_M:
            problems.append(
                f"จุดที่ {seq} สูง {alt:g} ม. เกินเพดาน {MAX_LEGAL_ALT_M:g} ม. ตามกฎการบินโดรน"
            )
    return problems


@router.get("/status")
async def mission_status():
    """สถานะงานภารกิจปัจจุบัน ใช้ให้ frontend รู้ว่าปุ่มไหนกดได้"""
    return {
        "status": "success",
        "busy": mission.is_busy(),
        "operation": state.mission_op,
        "progress": state.telemetry_data["missionProgress"],
    }


@router.post("/upload")
async def upload(req: MissionUploadRequest):
    if state.vehicle is None:
        return {"status": "error", "message": "Not connected"}

    items = req.items
    if not items:
        if not req.waypoints:
            return {"status": "error", "message": "No mission items provided"}
        # รูปแบบเดิม: พิกัดล้วน -> แปลงเป็นรายการแบบ Mission Planner ให้อัตโนมัติ
        items = mission.waypoints_to_items(
            req.waypoints, req.defaultAlt, state.telemetry_data.get("home")
        )

    if len(items) > MAX_MISSION_ITEMS:
        return {
            "status": "error",
            "message": f"จำนวนรายการ {len(items)} เกินขีดจำกัดของบอร์ด ({MAX_MISSION_ITEMS})",
        }

    # ด่านความสูง — ข้ามได้ด้วย allowUnsafeAlt เมื่อผู้ใช้ยืนยันแล้วเท่านั้น
    problems = check_altitudes(items)
    if problems and not req.allowUnsafeAlt:
        return {
            "status": "error",
            "message": "ความสูงของภารกิจไม่ปลอดภัย: " + " | ".join(problems[:5]),
            "altitudeProblems": problems,
        }

    # start_upload จะหยุดงานเดิมให้เองก่อนเริ่มงานใหม่
    await mission.start_upload(items, req.wpRadius)
    return {"status": "success", "message": "Mission upload started"}


@router.get("/download")
async def download():
    if state.vehicle is None:
        return {"status": "error", "message": "Not connected"}

    await mission.start_download()
    return {"status": "success", "message": "Mission download started"}


@router.get("/waypoints")
async def get_downloaded():
    """คืนทั้งรายการเต็ม (items) และพิกัดล้วน (waypoints) เพื่อความเข้ากันได้"""
    items = state.downloaded_items
    return {
        "status": "success",
        "items": [_dump(it) for it in items],
        "waypoints": [{"lat": it.lat, "lng": it.lng} for it in items[1:] if it.lat or it.lng],
    }


@router.post("/cancel")
async def cancel():
    """ยกเลิกงานภารกิจที่กำลังทำอยู่ และรอจนหยุดจริงก่อนตอบกลับ"""
    await mission.cancel_current()
    return {"status": "success", "message": "หยุดการทำงานเรียบร้อย"}
