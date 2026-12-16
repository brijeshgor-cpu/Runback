import SwiftUI
import Capacitor
import HealthKit

public struct CapacitorView: UIViewControllerRepresentable {
    public init() {}
    public func makeUIViewController(context: Context) -> CAPBridgeViewController { RunbackBridgeViewController() }
    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Registers Runback's local plugins with the Capacitor bridge.
class RunbackBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RunbackHealthPlugin())
    }
}

/// Reads running workouts from HealthKit on this device. Read-only: Runback never writes to Health,
/// and nothing read here leaves the phone — it is handed to the web layer, which stores it in IndexedDB.
@objc(RunbackHealthPlugin)
public class RunbackHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RunbackHealthPlugin"
    public let jsName = "RunbackHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fetchRuns", returnType: CAPPluginReturnPromise),
    ]

    private let store = HKHealthStore()

    private var readTypes: Set<HKObjectType> {
        [
            HKObjectType.workoutType(),
            HKQuantityType(.distanceWalkingRunning),
            HKQuantityType(.heartRate),
            HKQuantityType(.stepCount),
        ]
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
    }

    /// Shows Apple's permission sheet the first time. iOS never reveals whether read access was granted,
    /// so the caller learns that only from whether any runs come back.
    @objc func requestAuthorization(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health isn’t available on this device.")
            return
        }
        store.requestAuthorization(toShare: nil, read: readTypes) { ok, error in
            if let error = error { call.reject(error.localizedDescription); return }
            call.resolve(["requested": ok])
        }
    }

    /// Returns running workouts added or deleted since `anchor` (base64), or all of them when no anchor is given.
    @objc func fetchRuns(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health isn’t available on this device.")
            return
        }
        var anchor: HKQueryAnchor? = nil
        if let s = call.getString("anchor"), let data = Data(base64Encoded: s) {
            anchor = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
        }
        let predicate = HKQuery.predicateForWorkouts(with: .running)
        let query = HKAnchoredObjectQuery(type: HKObjectType.workoutType(), predicate: predicate, anchor: anchor, limit: HKObjectQueryNoLimit) { _, samples, deleted, newAnchor, error in
            if let error = error { call.reject(error.localizedDescription); return }
            let runs: [[String: Any]] = (samples ?? []).compactMap { ($0 as? HKWorkout).map(Self.encode) }
            let removed: [String] = (deleted ?? []).map { $0.uuid.uuidString }
            var anchorOut = ""
            if let a = newAnchor, let data = try? NSKeyedArchiver.archivedData(withRootObject: a, requiringSecureCoding: true) {
                anchorOut = data.base64EncodedString()
            }
            call.resolve(["runs": runs, "deleted": removed, "anchor": anchorOut])
        }
        store.execute(query)
    }

    /// Same shape the Health export importer produces, so both paths share validation and de-duplication.
    /// Values HealthKit doesn't have are sent as NSNull — never estimated.
    static func encode(_ w: HKWorkout) -> [String: Any] {
        let startSec = floor(w.startDate.timeIntervalSince1970)
        let startMs = Int64(startSec) * 1000
        let duration = w.duration
        let durR = Int(duration.rounded())

        var tz = TimeZone.current
        if let name = w.metadata?[HKMetadataKeyTimeZone] as? String, let t = TimeZone(identifier: name) { tz = t }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = tz
        let c = cal.dateComponents([.year, .month, .day, .hour, .minute], from: w.startDate)
        let localDate = String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
        let localMinutes = (c.hour ?? 0) * 60 + (c.minute ?? 0)
        let tzOffsetMin = tz.secondsFromGMT(for: w.startDate) / 60

        var distance: Any = NSNull()
        if let q = w.statistics(for: HKQuantityType(.distanceWalkingRunning))?.sumQuantity() {
            distance = q.doubleValue(for: .meter())
        } else if let q = w.totalDistance {
            distance = q.doubleValue(for: .meter())
        }
        if let d = distance as? Double, d <= 0 { distance = NSNull() }

        var avgHR: Any = NSNull()
        if let q = w.statistics(for: HKQuantityType(.heartRate))?.averageQuantity() {
            avgHR = q.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
        }

        var cadence: Any = NSNull()
        var cadenceKind: Any = NSNull()
        if duration >= 120, let q = w.statistics(for: HKQuantityType(.stepCount))?.sumQuantity() {
            cadence = Int((q.doubleValue(for: .count()) / (duration / 60)).rounded())
            cadenceKind = "derived-steps"
        }

        var elevation: Any = NSNull()
        if let q = w.metadata?[HKMetadataKeyElevationAscended] as? HKQuantity, q.is(compatibleWith: .meter()) {
            elevation = q.doubleValue(for: .meter())
        }

        var indoor: Any = NSNull()
        if let v = w.metadata?[HKMetadataKeyIndoorWorkout] as? NSNumber { indoor = v.boolValue }

        return [
            "id": "hk-\(startMs)-\(durR)",
            "externalId": w.uuid.uuidString,
            "source": "apple-health",
            "sourceName": w.sourceRevision.source.name,
            "startMs": startMs,
            "tzOffsetMin": tzOffsetMin,
            "localDate": localDate,
            "localMinutes": localMinutes,
            "durationSec": duration,
            "durationKind": "moving",
            "distanceM": distance,
            "avgHR": avgHR,
            "cadence": cadence,
            "cadenceKind": cadenceKind,
            "elevationGainM": elevation,
            "indoor": indoor,
            "route": NSNull(),
        ]
    }
}
