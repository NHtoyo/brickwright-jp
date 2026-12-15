"""Execute the embedded SPIKE controller source against small API mocks.

This exercises the Python program shipped to the hub, rather than a copied
test implementation. It is a deterministic behavior test, not a hub benchmark.
"""

import asyncio
import json
import re
import sys
import types
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
JS_SOURCE = ROOT / "static/extensions/CrispStrobe/legospike_turbowarp_transpile.js"
SOURCE_TEXT = JS_SOURCE.read_text(encoding="utf-8")
SOURCE_START = "const SPIKE3_CONTROLLER_SOURCE = String.raw`"
SOURCE_END = "\n`;\n\n  // LEGO's SPIKE 3 Python API"
source_start = SOURCE_TEXT.index(SOURCE_START) + len(SOURCE_START)
source_end = SOURCE_TEXT.index(SOURCE_END, source_start)
CONTROLLER_SOURCE = SOURCE_TEXT[source_start:source_end]
CONTROLLER_SOURCE = CONTROLLER_SOURCE.replace(
    "${SPIKE3_CONTROLLER_VERSION}", "5"
)
ENTRYPOINT = re.search(
    r"\ntry:\n    # A transferred Hub program is already the program entry point\.[\s\S]*\Z",
    CONTROLLER_SOURCE,
)
if not ENTRYPOINT:
    raise RuntimeError("embedded controller entrypoint was not found")
CONTROLLER_SOURCE = CONTROLLER_SOURCE[:ENTRYPOINT.start()] + "\n"


class StopLoop(BaseException):
    pass


class FakeTime:
    def __init__(self):
        self.now = 100

    def ticks_ms(self):
        return self.now

    def ticks_diff(self, new, old):
        return new - old


class FakeRunloop(types.ModuleType):
    def __init__(self, clock):
        super().__init__("runloop")
        self.clock = clock
        self.sleep_count = 0
        self.stop_after = None
        self.hook = None

    async def sleep_ms(self, milliseconds):
        self.sleep_count += 1
        self.clock.now += milliseconds
        if self.hook:
            self.hook(self.sleep_count)
        await asyncio.sleep(0)
        if self.stop_after is not None and self.sleep_count >= self.stop_after:
            raise StopLoop()


class FakeTunnel:
    def __init__(self):
        self.callback_handler = None
        self.messages = []
        self.send_attempts = 0
        self.fail_remaining = 0

    def callback(self, handler):
        self.callback_handler = handler

    def send(self, payload):
        self.send_attempts += 1
        if self.fail_remaining:
            self.fail_remaining -= 1
            raise OSError("simulated tunnel send failure")
        if not isinstance(payload, bytes):
            raise TypeError("module_tunnel.send requires bytes")
        self.messages.append(json.loads(payload.decode("utf-8").strip()))


class FakeReflectionSensor(types.ModuleType):
    def __init__(self):
        super().__init__("color_sensor")
        self.results = {name: 50 for name in "ABCDEF"}
        self.calls = []

    def reflection(self, port):
        self.calls.append(port)
        result = self.results[port]
        if isinstance(result, list):
            result = result.pop(0)
        if isinstance(result, BaseException):
            raise result
        return result


class FakeMotor(types.ModuleType):
    def __init__(self):
        super().__init__("motor")
        self.COAST = 0
        self.BRAKE = 1
        self.HOLD = 2
        self.SHORTEST_PATH = 0
        self.CLOCKWISE = 1
        self.COUNTERCLOCKWISE = 2
        self.READY = 0
        self.CANCELLED = 3
        self.calls = []
        self.job_error = None

    def run(self, *args, **kwargs):
        self.calls.append(("run", args, kwargs))

    def stop(self, *args, **kwargs):
        self.calls.append(("stop", args, kwargs))

    def set_duty_cycle(self, *args, **kwargs):
        self.calls.append(("set_duty_cycle", args, kwargs))

    async def _job(self, kind, args, kwargs):
        self.calls.append((kind, args, kwargs))
        await asyncio.sleep(0)
        if self.job_error:
            raise self.job_error
        return self.READY

    def run_for_degrees(self, *args, **kwargs):
        return self._job("run_for_degrees", args, kwargs)

    def run_for_time(self, *args, **kwargs):
        return self._job("run_for_time", args, kwargs)

    def run_to_absolute_position(self, *args, **kwargs):
        return self._job("run_to_absolute_position", args, kwargs)

    def reset_relative_position(self, *args, **kwargs):
        self.calls.append(("reset_relative_position", args, kwargs))


def module(name, **values):
    result = types.ModuleType(name)
    for key, value in values.items():
        setattr(result, key, value)
    return result


def load_controller():
    clock = FakeTime()
    tunnel = FakeTunnel()
    ports = types.SimpleNamespace(**{name: name for name in "ABCDEF"})
    motor = FakeMotor()
    reflection = FakeReflectionSensor()
    runloop = FakeRunloop(clock)
    sound = module("hub.sound", COAST=0, BRAKE=1, HOLD=2)
    sound.calls = []
    sound.stop = lambda: sound.calls.append(("stop",))
    sound.volume = lambda value: sound.calls.append(("volume", value))
    sound.beep = lambda *args, **kwargs: _completed_job(args, kwargs)
    light_matrix = module("hub.light_matrix")
    light_matrix.calls = []
    light_matrix.set_pixel = lambda *args: light_matrix.calls.append(("pixel", args))
    light_matrix.clear = lambda: light_matrix.calls.append(("clear",))
    light_matrix.show_image = lambda *args: light_matrix.calls.append(("image", args))
    light_matrix.write = _async_recording_call(light_matrix.calls, "write")
    hub = module("hub", config={"module_tunnel": tunnel}, port=ports,
                 sound=sound, light_matrix=light_matrix)
    hub.temperature = lambda: 25
    motion_sensor = module(
        "hub.motion_sensor", TAPPED=1, DOUBLE_TAPPED=2, SHAKEN=3, FALLING=4,
        TOP=0, FRONT=1, RIGHT=2, BOTTOM=3, BACK=4, LEFT=5,
    )
    motion_sensor.tilt_angles = lambda: (0, 0, 0)
    motion_sensor.angular_velocity = lambda filtered: (0, 0, 0)
    motion_sensor.acceleration = lambda filtered: (0, 0, 1000)
    motion_sensor.gesture = lambda: 0
    motion_sensor.up_face = lambda: motion_sensor.TOP
    motion_sensor.reset_yaw = lambda angle: None
    motion_sensor.set_yaw_face = lambda face: None
    button = module("hub.button", LEFT=0, RIGHT=1)
    button.pressed = lambda value: False
    light = module("hub.light", POWER=0, color=lambda *args: None)
    motor_pair = module(
        "motor_pair", PAIR_1=0, pair=lambda *args: None,
        move=lambda *args, **kwargs: None, stop=lambda *args, **kwargs: None,
    )
    orientation = module("orientation", UP=0, RIGHT=1, DOWN=2, LEFT=3)
    color = module("color", **{
        name: index for index, name in enumerate(
            ("BLACK", "MAGENTA", "PURPLE", "BLUE", "AZURE", "TURQUOISE",
             "GREEN", "YELLOW", "ORANGE", "RED", "WHITE")
        )
    })
    color_matrix = module("color_matrix", show=lambda *args: None,
                          get_pixel=lambda *args: (0, 0),
                          set_pixel=lambda *args: None, clear=lambda *args: None)
    distance_sensor = module("distance_sensor", show=lambda *args: None)
    force_sensor = module("force_sensor")
    stubs = {
        "hub": hub,
        "motor": motor,
        "motor_pair": motor_pair,
        "runloop": runloop,
        "time": module("time", ticks_ms=clock.ticks_ms, ticks_diff=clock.ticks_diff),
        "color_sensor": reflection,
        "color": color,
        "orientation": orientation,
        "color_matrix": color_matrix,
        "distance_sensor": distance_sensor,
        "force_sensor": force_sensor,
        "hub.motion_sensor": motion_sensor,
        "hub.button": button,
        "hub.light": light,
    }
    previous = {name: sys.modules.get(name) for name in stubs}
    sys.modules.update(stubs)
    namespace = {"__name__": "spike_controller_under_test"}
    try:
        exec(compile(CONTROLLER_SOURCE, str(JS_SOURCE), "exec"), namespace)
    finally:
        for name, prior in previous.items():
            if prior is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = prior
    return namespace, clock, tunnel, runloop, reflection, motor, sound


def _completed_job(_args, _kwargs):
    async def complete():
        return 0
    return complete()


def _async_recording_call(calls, name):
    async def record(*args):
        calls.append((name, args))
    return record


async def run_worker(worker, runloop, cycles, hook=None):
    runloop.sleep_count = 0
    runloop.stop_after = cycles
    runloop.hook = hook
    try:
        await worker()
    except StopLoop:
        pass
    finally:
        runloop.stop_after = None
        runloop.hook = None


def samples(tunnel, event="reflection"):
    return [message for message in tunnel.messages if message.get("e") == event]


class EmbeddedControllerRuntimeTests(unittest.TestCase):
    def test_embedded_program_initializes_real_callback_and_hello(self):
        namespace, _, tunnel, runloop, _, _, _ = load_controller()
        runloop.stop_after = 1
        with self.assertRaises(StopLoop):
            asyncio.run(namespace["_main"]())
        self.assertIs(tunnel.callback_handler, namespace["_receive"])
        tunnel.callback_handler(b'{"i":1,"c":"h"}')
        asyncio.run(namespace["_process_next"]())
        self.assertEqual(tunnel.messages[-1]["result"], "bw-spike-5")

    def test_controller_restart_registers_a_fresh_callback_and_resets_runtime_state(self):
        first, _, first_tunnel, _, _, first_motor, _ = load_controller()
        first["_initialize"]()
        first["_active"] = True
        first["_reflection_ports"].add("A")
        first["_reflection_sequence"] = 19
        first["_active_motor_ports"].add("B")
        first_motor.calls.append(("run", ("B",), {}))

        restarted, _, restarted_tunnel, _, _, _, _ = load_controller()
        restarted["_initialize"]()

        self.assertIs(first_tunnel.callback_handler, first["_receive"])
        self.assertIs(restarted_tunnel.callback_handler, restarted["_receive"])
        self.assertIsNot(first_tunnel.callback_handler, restarted_tunnel.callback_handler)
        self.assertFalse(restarted["_active"])
        self.assertEqual(restarted["_reflection_ports"], set())
        self.assertEqual(restarted["_reflection_sequence"], 0)
        self.assertEqual(restarted["_active_motor_ports"], set())

    def test_same_reflection_value_is_sent_for_every_api_result(self):
        namespace, _, tunnel, runloop, sensor, _, _ = load_controller()
        namespace["_reflection_ports"].add("A")
        sensor.results["A"] = 50
        asyncio.run(run_worker(namespace["_reflection_worker"], runloop, 100))
        transmitted = [sample for frame in samples(tunnel) for sample in frame["v"]]
        self.assertEqual(len(sensor.calls), 100)
        self.assertEqual(len(transmitted), 100)
        self.assertEqual([sample[1] for sample in transmitted], [50] * 100)

    def test_changing_reflection_values_and_multiple_ports_are_all_sent(self):
        namespace, _, tunnel, runloop, sensor, _, _ = load_controller()
        namespace["_reflection_ports"].update(("A", "B"))
        sensor.results["A"] = list(range(0, 100, 2))
        sensor.results["B"] = list(range(1, 100, 2))
        asyncio.run(run_worker(namespace["_reflection_worker"], runloop, 50))
        transmitted = [sample for frame in samples(tunnel) for sample in frame["v"]]
        self.assertEqual(len(sensor.calls), 100)
        self.assertEqual(len(transmitted), 100)
        self.assertEqual({sample[0] for sample in transmitted}, {0, 1})
        self.assertEqual({sample[1] for sample in transmitted}, set(range(100)))

    def test_invalid_and_raising_sensor_api_values_recover(self):
        namespace, _, tunnel, runloop, sensor, _, _ = load_controller()
        namespace["_reflection_ports"].add("A")
        sensor.results["A"] = [101, OSError("sensor unavailable"), 55]
        asyncio.run(run_worker(namespace["_reflection_worker"], runloop, 3))
        self.assertEqual(namespace["_reflection_invalid_result_count"], 1)
        self.assertEqual(namespace["_reflection_read_error_count"], 1)
        self.assertEqual(namespace["_reflection_valid_result_count"], 1)
        self.assertEqual([sample[1] for frame in samples(tunnel) for sample in frame["v"]], [55])
        self.assertEqual(namespace["_reflection_last_values"], {"A": 55})

    def test_repeated_send_failures_are_counted_and_recovery_sends_again(self):
        namespace, _, tunnel, runloop, sensor, _, _ = load_controller()
        namespace["_reflection_ports"].add("A")
        sensor.results["A"] = 25
        tunnel.fail_remaining = 4
        asyncio.run(run_worker(namespace["_reflection_worker"], runloop, 4))
        self.assertEqual(namespace["_reflection_send_error_count"], 4)
        self.assertEqual(samples(tunnel), [])
        asyncio.run(run_worker(namespace["_reflection_worker"], runloop, 5))
        self.assertEqual(len([s for frame in samples(tunnel) for s in frame["v"]]), 5)
        self.assertEqual(namespace["_reflection_sample_send_success_count"], 5)

    def test_reflection_reconfiguration_clears_sequences_and_selects_new_port(self):
        namespace, _, tunnel, runloop, sensor, _, _ = load_controller()
        namespace["_reflection_ports"].add("A")
        namespace["_reflection_port_sequences"]["A"] = 9
        command = json.dumps({"i": 11, "c": "R", "z": ["B"], "g": 7}).encode()
        tunnel.callback_handler = namespace["_receive"]
        tunnel.callback_handler(command)
        asyncio.run(namespace["_process_next"]())
        self.assertEqual(namespace["_reflection_configuration_generation"], 7)
        self.assertEqual(namespace["_reflection_ports"], {"B"})
        self.assertEqual(namespace["_reflection_port_sequences"], {})
        asyncio.run(run_worker(namespace["_reflection_worker"], runloop, 2))
        self.assertEqual(sensor.calls, ["B", "B"])

    def test_motor_dispatch_and_reflection_worker_run_concurrently(self):
        namespace, _, tunnel, runloop, _, motor, _ = load_controller()
        namespace["_reflection_ports"].add("A")

        async def run_both():
            await asyncio.gather(
                namespace["_dispatch"]({"i": 20, "c": "r", "p": "A", "v": 500}),
                run_worker(namespace["_reflection_worker"], runloop, 20),
            )

        asyncio.run(run_both())
        self.assertTrue(any(call[0] == "run" for call in motor.calls))
        self.assertEqual(len([s for frame in samples(tunnel) for s in frame["v"]]), 20)
        self.assertIn({"i": 20, "ok": True, "result": {"state": "started"}}, tunnel.messages)

    def test_job_success_and_hardware_exception_are_reported(self):
        namespace, _, tunnel, _, _, motor, _ = load_controller()
        asyncio.run(namespace["_dispatch"]({
            "i": 30, "c": "d", "p": "A", "d": 90, "v": 200,
        }))
        asyncio.run(namespace["_run_job"](namespace["_job_queue"].pop(0)))
        self.assertTrue(any(message.get("i") == 30 and
                            message.get("result") == {"state": "completed"}
                            for message in tunnel.messages))
        motor.job_error = RuntimeError("simulated movement failure")
        asyncio.run(namespace["_dispatch"]({
            "i": 31, "c": "d", "p": "A", "d": 90, "v": 200,
        }))
        asyncio.run(namespace["_run_job"](namespace["_job_queue"].pop(0)))
        self.assertTrue(any(message.get("i") == 31 and
                            message.get("error") == "hardware_job_failed"
                            for message in tunnel.messages))

    def test_emergency_stop_preempts_queued_work_during_fast_sampling(self):
        namespace, _, tunnel, runloop, _, motor, sound = load_controller()
        namespace["_initialize"]()
        namespace["_reflection_ports"].add("A")
        namespace["_active_motor_ports"].add("A")
        namespace["_active"] = True
        namespace["_queue"].append({"i": 40, "c": "s"})

        async def pending_job():
            await asyncio.sleep(1)

        awaitable = pending_job()
        namespace["_job_queue"].append({
            "id": 41, "awaitable": awaitable, "kind": "motor",
            "data": {"port": "A"}, "generation": namespace["_job_generation"],
        })

        def stop_at_fifth_sample(cycle):
            if cycle == 5:
                tunnel.callback_handler(json.dumps({"i": 42, "c": "x"}).encode())
                raise StopLoop()

        runloop.hook = stop_at_fifth_sample
        with self.assertRaises(StopLoop):
            asyncio.run(namespace["_reflection_worker"]())
        self.assertTrue(namespace["_emergency_stopped"])
        self.assertFalse(namespace["_active"])
        self.assertEqual(namespace["_queue"], [])
        self.assertEqual(namespace["_job_queue"], [])
        self.assertTrue(any(call[0] == "stop" for call in motor.calls))
        self.assertIn(("stop",), sound.calls)
        self.assertTrue(any(message.get("i") == 40 and message.get("error") == "cancelled"
                            for message in tunnel.messages))
        self.assertTrue(any(message.get("i") == 42 and message.get("ok") is True
                            for message in tunnel.messages))

    def test_watchdog_stops_active_motor_after_heartbeat_loss(self):
        namespace, clock, _, _, _, motor, sound = load_controller()
        namespace["_active"] = True
        namespace["_last_heartbeat"] = 100
        namespace["_active_motor_ports"].add("C")
        clock.now = 3101
        self.assertTrue(asyncio.run(namespace["_check_watchdog"]()))
        self.assertFalse(namespace["_active"])
        self.assertTrue(any(call[0] == "stop" and call[1][0] == "C" for call in motor.calls))
        self.assertIn(("stop",), sound.calls)


if __name__ == "__main__":
    unittest.main(verbosity=2)
