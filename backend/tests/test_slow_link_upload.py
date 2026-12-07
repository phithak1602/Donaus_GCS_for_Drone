"""อัปโหลดภารกิจผ่านลิงก์ที่หน่วง — เคสจริงจากหน้างาน

รันด้วย:  python tests/test_slow_link_upload.py     (ไม่ต้องรัน backend ก่อน)

อาการที่ผู้ใช้เจอ
----------------
    Sending MISSION_COUNT: 9 (Attempt 1)
    Sending MISSION_COUNT: 9 (Attempt 2)
    Sending MISSION_COUNT: 9 (Attempt 3)
    Got MISSION_ACK: 15

MISSION_ACK 15 = MAV_MISSION_OPERATION_CANCELLED

สาเหตุ
-----
เราย้ำ MISSION_COUNT ทุก 2 วินาที ซึ่งสั้นเกินไปสำหรับวิทยุ 57600 ที่มี
RTCM ปนอยู่  ArduPilot ได้ COUNT ซ้ำระหว่างที่รอบเดิมยังไม่จบ จึงทิ้งรอบเดิม
แล้วตอบ CANCELLED กลับมา  โค้ดเดิมนับ ACK ใด ๆ ว่า "เริ่มโอนแล้ว"
จึงหยุดย้ำแล้วไปรายงานว่า "บอร์ดปฏิเสธภารกิจ"

สองข้อที่ต้องรับประกัน
  ก) ลิงก์หน่วงถึง 4 วินาที ต้องอัปโหลดสำเร็จ ไม่ใช่ยอมแพ้
  ข) ACK ที่มาช้าจากคำสั่งก่อนหน้า ต้องไม่ถูกนับว่า "อัปโหลดสำเร็จ"
     (อันตรายกว่าข้อแรก เพราะรายงานว่าสำเร็จทั้งที่ยังไม่ได้ส่งจุดไปเลย)
"""
import asyncio
import io
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

from pymavlink import mavutil  # noqa: E402

from app import mavlink_link, mission, state  # noqa: E402
from app.models import MissionItem  # noqa: E402
from tests.fake_rover import FakeRover  # noqa: E402

PASS = 0
FAIL = 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ผ่าน  {name}")
    else:
        FAIL += 1
        print(f"  ล้มเหลว  {name} {detail}")


def head(s):
    print(f"\n[{s}]")


def make_items(n):
    items = [MissionItem(seq=0, frame=0, command=16, current=1,
                         lat=18.81, lng=98.4423, alt=0.0)]
    for i in range(1, n):
        items.append(MissionItem(seq=i, frame=3, command=16,
                                 lat=18.81 + i * 1e-4, lng=98.4423, alt=1.0))
    return items


def connect(port):
    """ต่อ backend เข้ากับรถจำลองผ่าน UDP"""
    conn = mavutil.mavlink_connection(f"udpin:127.0.0.1:{port}", source_system=255)
    state.vehicle = conn
    state.vehicle_lock_owner = None
    return conn


def pump(conn, seconds):
    """อ่านข้อความแทนเธรด MAVLink จริง (เธรดนั้นไม่ได้รันในเทสต์นี้)"""
    end = time.time() + seconds
    while time.time() < end:
        msg = conn.recv_match(blocking=False)
        if msg is None:
            time.sleep(0.002)
            continue
        t = msg.get_type()
        if t in ("MISSION_REQUEST", "MISSION_REQUEST_INT"):
            state.mission_events["requests"][msg.seq] = time.time()
            state.telemetry_data["missionProgress"]["current"] = max(
                state.telemetry_data["missionProgress"]["current"], msg.seq
            )
            mavlink_link._send_mission_item(msg.seq)
        elif t == "MISSION_ACK":
            state.mission_events["ack"] = msg.type


async def run_upload(items, pump_conn, seconds=40):
    """รันงานอัปโหลดพร้อมปั๊มข้อความไปด้วย"""
    task = asyncio.create_task(mission.upload_mission(items))
    end = time.time() + seconds
    while not task.done() and time.time() < end:
        await asyncio.to_thread(pump, pump_conn, 0.05)
    if not task.done():
        state.cancel_mission_flag = True
        await asyncio.sleep(0.5)
    try:
        await asyncio.wait_for(asyncio.shield(task), timeout=5.0)
    except Exception:
        pass
    return task


print("=" * 74)
print("  อัปโหลดภารกิจผ่านลิงก์ที่หน่วง")
print("=" * 74)

# ---------------------------------------------------------------------------
head("1. ลิงก์หน่วง 4 วินาที ต้องอัปโหลดสำเร็จ (เคสจริงจากหน้างาน)")
# ---------------------------------------------------------------------------
rover = FakeRover(endpoint="udpout:127.0.0.1:14591",
                  first_request_delay=4.0, cancel_on_recount=True)
rover.start()
time.sleep(0.6)
conn = connect(14591)
state.mission_events["requests"].clear()
state.mission_events["ack"] = None
state.telemetry_data.setdefault("alerts", []).clear()

items = make_items(9)
asyncio.run(run_upload(items, conn, seconds=45))

print(f"     log ของรถจำลอง: {' | '.join(rover.log[:8])}")
print(f"     ยกเลิกไปทั้งหมด {rover.cancels_sent} ครั้ง · ได้จุดครบ {len(rover.received_items)}/9")
"""
ต้องไม่ย้ำเลยกับลิงก์หน่วง 4 วินาที

ทุกครั้งที่ย้ำ บอร์ดจะทิ้งรอบเดิมแล้วเริ่มนับใหม่ ยิ่งย้ำยิ่งไม่มีวันทัน
(รอบละ 2 วินาที: ได้จุดไปแค่ 1 จาก 9 แล้วล้มเหลว)
การรอครั้งแรก 5 วินาทีจึงยาวพอที่จะไม่ต้องย้ำเลย
"""
check("ไม่ย้ำ COUNT เลยกับลิงก์หน่วง 4 วินาที",
      rover.cancels_sent == 0, f"ยกเลิก {rover.cancels_sent} ครั้ง")
check("ได้รับจุดครบทั้ง 9 จุด", len(rover.received_items) == 9,
      f"ได้ {len(rover.received_items)} จุด")
check("รถจำลองรายงานว่าโอนจบแล้ว", rover.upload_finished is True)
alerts = " | ".join(a.get("text", "") for a in state.telemetry_data.get("alerts", []))
check("แจ้งผู้ใช้ว่าสำเร็จ", "สำเร็จ" in alerts, alerts[:120])
rover.running = False
time.sleep(0.4)

# ---------------------------------------------------------------------------
head("2. ACK ที่มาช้า ต้องไม่ถูกนับว่าอัปโหลดสำเร็จ")
# ---------------------------------------------------------------------------
"""
เดิมนับ MISSION_ACK ใด ๆ ว่า "เริ่มโอนแล้ว" ถ้า ACK ของ MISSION_CLEAR_ALL
มาช้าจนตกมาถึงช่วง MISSION_COUNT มันจะถูกนับ แล้วลูปถัดไปเห็นว่าเป็น
ACCEPTED ก็รายงานว่าอัปโหลดสำเร็จ ทั้งที่ยังไม่ได้ส่งจุดไปสักจุดเดียว
"""
state.mission_events["requests"].clear()
state.mission_events["ack"] = None
state.telemetry_data.setdefault("alerts", []).clear()
state.upload_items = []
state.telemetry_data["totalWaypoints"] = 0


class _SilentRover(FakeRover):
    """บอร์ดที่ตอบ ACCEPTED ช้า ๆ แต่ไม่เคยขอรายการเลย"""

    def _handle(self, msg):
        t = msg.get_type()
        if t == "MISSION_COUNT":
            self.log.append(f"MISSION_COUNT {msg.count}")
            time.sleep(0.8)
            self.mav.mav.mission_ack_send(255, 190, mavutil.mavlink.MAV_MISSION_ACCEPTED)
            return
        if t == "MISSION_CLEAR_ALL":
            self.log.append("MISSION_CLEAR_ALL")
            return
        super()._handle(msg)


silent = _SilentRover(endpoint="udpout:127.0.0.1:14592")
silent.start()
time.sleep(0.6)
conn2 = connect(14592)
asyncio.run(run_upload(make_items(9), conn2, seconds=45))

alerts2 = " | ".join(a.get("text", "") for a in state.telemetry_data.get("alerts", []))
print(f"     ข้อความที่แจ้งผู้ใช้: {alerts2[:160]}")
check("ไม่รายงานว่าสำเร็จ ทั้งที่ไม่มีจุดไหนถูกส่งเลย",
      "สำเร็จ" not in alerts2, alerts2[:120])
check("รายงานว่าล้มเหลวแทน", "ล้มเหลว" in alerts2, alerts2[:120])
check("ไม่ตั้งจำนวน waypoint ทั้งที่ยังไม่ได้ส่ง",
      state.telemetry_data.get("totalWaypoints") == 0,
      str(state.telemetry_data.get("totalWaypoints")))
check("บอร์ดไม่เคยได้รับจุดเลยจริง ๆ", len(silent.received_items) == 0)
silent.running = False
time.sleep(0.4)

# ---------------------------------------------------------------------------
head("3. แปลรหัส MISSION_ACK เป็นภาษาคน")
# ---------------------------------------------------------------------------
check("รหัส 15 = การโอนถูกยกเลิก", mission._ack_name(15) == "การโอนถูกยกเลิก")
check("รหัส 0 = รับแล้ว", mission._ack_name(0) == "รับแล้ว")
check("รหัส 4 = หน่วยความจำไม่พอ", mission._ack_name(4) == "หน่วยความจำไม่พอ")
check("รหัส 8 = พารามิเตอร์ที่ 3 ไม่ถูกต้อง", mission._ack_name(8) == "พารามิเตอร์ที่ 3 ไม่ถูกต้อง")
check("ไม่มีคำตอบ", mission._ack_name(None) == "ไม่มีคำตอบ")
check("รหัสแปลก ๆ ก็ไม่ระเบิด", "99" in mission._ack_name(99))

# ---------------------------------------------------------------------------
head("4. รอให้นานขึ้นทุกครั้งที่ลองใหม่")
# ---------------------------------------------------------------------------
src = io.open(
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                 "app", "mission.py"),
    encoding="utf-8",
).read()
check("รอครั้งแรกนานพอสำหรับลิงก์ช้า และถอยยาวขึ้นทุกรอบ",
      "5.0 + attempt + count / 30.0" in src)
_loop = src.split("started = False")[1].split("if not started:")[0]
check("ล้าง ACK ค้างก่อนยิง MISSION_COUNT ทุกครั้ง",
      'state.mission_events["ack"] = None' in _loop, _loop[:80])
check("สัญญาณเริ่มโอนดูจาก requests เท่านั้น",
      'lambda: bool(state.mission_events["requests"]),' in src)

state.vehicle = None
print("\n" + "=" * 74)
print(f"ผลรวม: ผ่าน {PASS} / ล้มเหลว {FAIL}")
print("=" * 74)
sys.exit(1 if FAIL else 0)
