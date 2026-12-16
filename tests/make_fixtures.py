"""Builds synthetic Apple Health exports for testing (fictional data).
Covers: legacy attribute format, iOS16+ WorkoutStatistics format, miles, time zones,
missing distance, self-closing workouts, non-running workouts, duplicates from two apps,
treadmill runs, routes, a corrupt date, and many unrelated <Record> rows."""
import sys, os, zipfile, random, datetime as dt

random.seed(7)
OUT = sys.argv[1] if len(sys.argv) > 1 else 'tests/fixtures'
RECORDS = int(sys.argv[2]) if len(sys.argv) > 2 else 2000
os.makedirs(OUT, exist_ok=True)

HEADER = '''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [
<!ELEMENT HealthData (ExportDate,Me,(Record|Correlation|Workout|ActivitySummary|ClinicalRecord)*)>
<!ATTLIST Workout
  workoutActivityType   CDATA #REQUIRED
  duration              CDATA #IMPLIED
>
]>
<HealthData locale="en_GB">
 <ExportDate value="2026-12-10 21:04:11 +0000"/>
 <Me HKCharacteristicTypeIdentifierDateOfBirth="" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexNotSet"/>
'''

def fmt(t, off='+0000'):
    return t.strftime('%Y-%m-%d %H:%M:%S ') + off

def record(t):
    return f' <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Phone" sourceVersion="17.1" unit="count" creationDate="{fmt(t)}" startDate="{fmt(t)}" endDate="{fmt(t)}" value="{random.randint(5,900)}"/>\n'

def legacy_run(t, km, minutes, off='+0000', unit='km', src='Runner’s Watch &amp; Co'):
    end = t + dt.timedelta(minutes=minutes)
    dist = km if unit == 'km' else km / 1.609344
    return (f' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="{minutes:.4f}" durationUnit="min" '
            f'totalDistance="{dist:.4f}" totalDistanceUnit="{unit}" totalEnergyBurned="300" totalEnergyBurnedUnit="kcal" '
            f'sourceName="{src}" sourceVersion="9.0" creationDate="{fmt(end, off)}" startDate="{fmt(t, off)}" endDate="{fmt(end, off)}">\n'
            f'  <MetadataEntry key="HKIndoorWorkout" value="0"/>\n'
            f'  <MetadataEntry key="HKElevationAscended" value="{int(km*900)} cm"/>\n'
            f' </Workout>\n')

def modern_run(t, km, minutes, hr=150, indoor=False, off='+0100', route=None, steps=True):
    end = t + dt.timedelta(minutes=minutes)
    s = (f' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="{minutes*60:.1f}" durationUnit="s" sourceName="Apple Watch" '
         f'sourceVersion="10.1" device="&lt;&lt;HKDevice: 0x1&gt;&gt;" creationDate="{fmt(end, off)}" startDate="{fmt(t, off)}" endDate="{fmt(end, off)}">\n'
         f'  <MetadataEntry key="HKIndoorWorkout" value="{1 if indoor else 0}"/>\n'
         f'  <MetadataEntry key="HKAverageMETs" value="9.8 kcal/hr·kg"/>\n')
    if not indoor:
        s += f'  <MetadataEntry key="HKElevationAscended" value="{int(km*12)} m"/>\n'
    s += f'  <WorkoutEvent type="HKWorkoutEventTypeSegment" date="{fmt(t, off)}" duration="5" durationUnit="min"/>\n'
    s += f'  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" startDate="{fmt(t, off)}" endDate="{fmt(end, off)}" sum="310" unit="kcal"/>\n'
    s += f'  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" startDate="{fmt(t, off)}" endDate="{fmt(end, off)}" sum="{km:.5f}" unit="km"/>\n'
    s += f'  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" startDate="{fmt(t, off)}" endDate="{fmt(end, off)}" average="{hr}" minimum="98" maximum="175" unit="count/min"/>\n'
    if steps:
        s += f'  <WorkoutStatistics type="HKQuantityTypeIdentifierStepCount" startDate="{fmt(t, off)}" endDate="{fmt(end, off)}" sum="{int(minutes*164)}" unit="count"/>\n'
    if route:
        s += ('  <WorkoutRoute sourceName="Apple Watch" sourceVersion="10.1" creationDate="x" startDate="x" endDate="x">\n'
              '   <MetadataEntry key="HKMetadataKeySyncVersion" value="2"/>\n'
              f'   <FileReference path="/workout-routes/{route}"/>\n  </WorkoutRoute>\n')
    s += ' </Workout>\n'
    return s

def gpx(n=400):
    pts = ''.join(f'<trkpt lon="{-0.1+i*0.0001:.6f}" lat="{51.5+i*0.00005:.6f}"><ele>{20+i%7}</ele><time>2025-01-01T08:00:00Z</time></trkpt>' for i in range(n))
    return f'<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>{pts}</trkseg></trk></gpx>'

parts = [HEADER]
expected = {'runs': 0}
t0 = dt.datetime(2023, 1, 3, 7, 0)
recs_per = max(1, RECORDS // 400)
# Regular history 2023-01 .. 2024-06: ~3 runs/week legacy format (km), some miles
t = t0
while t < dt.datetime(2024, 6, 30):
    for _ in range(recs_per): parts.append(record(t))
    for dday, hh in ((0, 7), (2, 18), (5, 9)):
        rt = t + dt.timedelta(days=dday, hours=hh - 7)
        if random.random() < 0.15: continue
        km = 5.0 + random.random() * 1.2 if dday != 5 else 8 + random.random() * 2
        unit = 'mi' if random.random() < 0.2 else 'km'
        parts.append(legacy_run(rt, km, km * 5.5, unit=unit)); expected['runs'] += 1
    # a cycling workout to ignore
    parts.append(f' <Workout workoutActivityType="HKWorkoutActivityTypeCycling" duration="40" durationUnit="min" totalDistance="15" totalDistanceUnit="km" sourceName="Watch" startDate="{fmt(t)}" endDate="{fmt(t)}"/>\n')
    t += dt.timedelta(days=7)
# Long break, then comeback in Oct 2026 using the modern format, British Summer Time then GMT
t = dt.datetime(2026, 10, 12, 18, 30)
i = 0
while t < dt.datetime(2026, 12, 10):
    off = '+0100' if t < dt.datetime(2026, 10, 25) else '+0000'
    for _ in range(recs_per): parts.append(record(t))
    km = 3 + i * 0.15
    route = f'route_{t:%Y-%m-%d_%H.%M}.gpx' if i % 3 == 0 else None
    parts.append(modern_run(t, km, km * 6.4, hr=158 - i % 4, indoor=(i % 5 == 4), off=off, route=route)); expected['runs'] += 1
    if route: parts.append(('ROUTE', route))
    i += 1
    t += dt.timedelta(days=3 if i % 2 else 4)
# Edge cases
parts.append(' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="25" durationUnit="min" sourceName="Treadmill App" startDate="2026-11-20 06:10:00 -0500" endDate="2026-11-20 06:35:00 -0500"/>\n'); expected['runs'] += 1  # no distance, self-closing, other tz
parts.append(' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" sourceName="Old App" startDate="2026-11-22 07:00:00 +0000" endDate="2026-11-22 07:31:00 +0000" totalDistance="5.1" totalDistanceUnit="km"></Workout>\n'); expected['runs'] += 1  # no duration attr -> elapsed
parts.append(' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" sourceName="Broken" startDate="not a date" endDate="also bad"/>\n')  # invalid
parts.append(' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="0" durationUnit="min" sourceName="Zero" startDate="2026-11-23 07:00:00 +0000" endDate="2026-11-23 07:00:00 +0000"/>\n')  # invalid duration
# Same run recorded by a second app (overlaps an existing comeback run: 2026-10-12 18:30 +0100)
parts.append(' <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="19" durationUnit="min" totalDistance="3.0" totalDistanceUnit="km" sourceName="Other Running App" startDate="2026-10-12 18:31:00 +0100" endDate="2026-10-12 18:50:00 +0100"/>\n'); expected['runs'] += 1
parts.append('</HealthData>\n')

routes = [p[1] for p in parts if isinstance(p, tuple)]
xml = ''.join(p for p in parts if not isinstance(p, tuple))
with open(f'{OUT}/export.xml', 'w', encoding='utf-8') as f: f.write(xml)
def build_zip(path, force64=False):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        with z.open('apple_health_export/export.xml', 'w', force_zip64=force64) as f: f.write(xml.encode())
        z.writestr('apple_health_export/export_cda.xml', '<ClinicalDocument/>')
        for r in routes: z.writestr(f'apple_health_export/workout-routes/{r}', gpx())
build_zip(f'{OUT}/export.zip')
build_zip(f'{OUT}/export64.zip', force64=True)
with open(f'{OUT}/not-health.xml', 'w') as f: f.write('<?xml version="1.0"?><root><Workout workoutActivityType="HKWorkoutActivityTypeRunning"/></root>')
with open(f'{OUT}/empty-health.xml', 'w') as f: f.write(HEADER + '</HealthData>\n')
print({'runs_in_file': expected['runs'], 'routes': len(routes), 'xml_bytes': len(xml)})
