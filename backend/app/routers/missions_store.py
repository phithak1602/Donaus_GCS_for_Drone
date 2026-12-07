"""จัดเก็บ "แผนบิน" (ขอบเขต/เส้น/เขตห้ามบิน/เส้นทาง/ความสูง) ไว้บนเซิร์ฟเวอร์"""
import json
import os

from fastapi import APIRouter

from ..config import MISSIONS_DIR, WAYPOINT_DIR
from ..models import MissionFileRequest

router = APIRouter(tags=["missions"])

ACTIVE_FILE = os.path.join(WAYPOINT_DIR, "active.json")


def _payload(req: MissionFileRequest):
    return {
        "savedPolygon": req.savedPolygon,
        "savedLine": req.savedLine,
        "obstacles": req.obstacles,
        "generatedWaypoints": req.generatedWaypoints,
        "returnPath": req.returnPath,
        "stationPoint": req.stationPoint,
        "delivery": req.delivery,
        "patrol": req.patrol,
        # ความสูงต้องเก็บไปกับแผนบินเสมอ ไม่งั้นเปิดแผนเก่าขึ้นมาแล้วอัปโหลด
        # โดรนจะบินคนละความสูงกับที่วางแผนไว้ โดยไม่มีอะไรบอก
        "altitude": req.altitude,
    }


@router.get("/api/missions")
def list_missions():
    try:
        files = [f for f in os.listdir(MISSIONS_DIR) if f.endswith(".json")]
        return {"status": "success", "missions": [f[: -len(".json")] for f in files]}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@router.post("/api/missions/save")
def save_mission(req: MissionFileRequest):
    try:
        path = os.path.join(MISSIONS_DIR, f"{req.name}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(_payload(req), f, ensure_ascii=False, indent=2)
        return {"status": "success", "message": f"Saved {req.name}"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@router.get("/api/missions/{name}")
def get_mission(name: str):
    try:
        path = os.path.join(MISSIONS_DIR, f"{name}.json")
        if not os.path.exists(path):
            return {"status": "error", "message": "Mission not found"}
        with open(path, "r", encoding="utf-8") as f:
            return {"status": "success", "data": json.load(f)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@router.delete("/api/missions/{name}")
def delete_mission(name: str):
    try:
        path = os.path.join(MISSIONS_DIR, f"{name}.json")
        if os.path.exists(path):
            os.remove(path)
            return {"status": "success", "message": "Deleted"}
        return {"status": "error", "message": "Mission not found"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@router.post("/api/waypoint/active")
def save_active(req: MissionFileRequest):
    try:
        with open(ACTIVE_FILE, "w", encoding="utf-8") as f:
            json.dump(_payload(req), f, ensure_ascii=False, indent=2)
        return {"status": "success", "message": "Active waypoint saved"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@router.get("/api/waypoint/active")
def get_active():
    try:
        if not os.path.exists(ACTIVE_FILE):
            return {"status": "error", "message": "No active waypoint found"}
        with open(ACTIVE_FILE, "r", encoding="utf-8") as f:
            return {"status": "success", "data": json.load(f)}
    except Exception as e:
        return {"status": "error", "message": str(e)}
