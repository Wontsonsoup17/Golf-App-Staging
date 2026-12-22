// Live GPS yardages (added v212). Works out front / center / back of the green
// on the phone from course-geo.js. No API, key or server; the player's position
// is never saved or sent anywhere.
(function() {
  var YD = 1.0936133, R = 6371000, RAD = Math.PI / 180;
  var MAX_YDS = 1000;      // further than this from the green = not on this hole
  var STALE_MS = 30000;    // hide yardages when the last fix is older than this
  var PREF = 'gps-yardages-on';
  var cur = null, fix = null, watchId = null, err = '';

  // Green for hole index 0-17, or null when the hole is not mapped.
  function greenFor(course, idx) {
    if (typeof COURSE_GEO === 'undefined' || !course) return null;
    var hole = course.holes && course.holes[idx];
    if (!hole || hole._isTemp) return null;           // temp holes have no mapped green
    var geo = COURSE_GEO[course.id];
    if (!geo) return null;
    if (Array.isArray(geo)) return geo[idx] || null;
    var nine = geo[hole._nine];                       // 27-hole courses
    return (nine && nine[idx % 9]) || null;
  }

  // Yards from the player to the front, center and back of the green, measured
  // along the line from the player through the center of the green.
  function distances(lat, lon, green) {
    var kx = Math.cos(green.c[0] * RAD) * RAD * R * YD, ky = RAD * R * YD;
    function xy(p) { return [(p[1] - lon) * kx, (p[0] - lat) * ky]; }
    var c = xy(green.c), dc = Math.sqrt(c[0] * c[0] + c[1] * c[1]);
    var P = green.g.map(xy), hits = [], on = false;
    var ux = dc ? c[0] / dc : 1, uy = dc ? c[1] / dc : 0;
    for (var i = 0; i < P.length; i++) {
      var a = P[i], b = P[(i + 1) % P.length];
      // a and b as (along the line, across it)
      var a1 = a[0] * ux + a[1] * uy, a2 = a[1] * ux - a[0] * uy;
      var b1 = b[0] * ux + b[1] * uy, b2 = b[1] * ux - b[0] * uy;
      if ((a2 > 0) !== (b2 > 0)) {
        var h = a1 + (b1 - a1) * (a2 / (a2 - b2));
        hits.push(h);
        if (h > 0) on = !on;                          // odd crossings ahead = on the green
      }
    }
    var ahead = hits.filter(function(h) { return h > 0; });
    return {
      front: on || !ahead.length ? 0 : Math.round(Math.min.apply(null, ahead)),
      center: Math.round(dc),
      back: ahead.length ? Math.round(Math.max.apply(null, ahead)) : Math.round(dc),
      onGreen: on
    };
  }

  function pref(v) {
    try {
      if (v === undefined) return localStorage.getItem(PREF) === '1';
      localStorage.setItem(PREF, v ? '1' : '0');
    } catch (e) { return false; }
  }

  function msg(text) { return '<div class="gps-msg">' + text + '</div>'; }

  function inner() {
    if (!cur) return '';
    var credit = '<div class="gps-foot">{X}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap contributors</a></div>';
    if (!pref()) {
      return '<button class="gps-on-btn" onclick="gpsTurnOn()">&#128205; Show yards to the green</button>' + credit.replace('{X}', '');
    }
    var off = '<button class="gps-off-btn" onclick="gpsTurnOff()">Turn off</button>';
    if (err) return msg(err) + '<button class="gps-on-btn" onclick="gpsTurnOn()">Try again</button>' + credit.replace('{X}', off);
    if (!fix || Date.now() - fix.at > STALE_MS) return msg('Finding your position&hellip;') + credit.replace('{X}', off);
    var d = distances(fix.lat, fix.lon, cur);
    if (d.center > MAX_YDS) return msg('You&rsquo;re too far from this hole for yardages.') + credit.replace('{X}', off);
    var acc = Math.round(fix.acc * YD);
    var body = d.onGreen ? msg('You&rsquo;re on the green') :
      '<div class="gps-row">' +
        '<div class="gps-cell"><b>' + d.front + '</b><span>Front</span></div>' +
        '<div class="gps-cell main"><b>' + d.center + '</b><span>Center</span></div>' +
        '<div class="gps-cell"><b>' + d.back + '</b><span>Back</span></div>' +
      '</div>';
    return body + credit.replace('{X}', '<span class="' + (acc > 20 ? 'gps-weak' : '') + '">' +
      (acc > 20 ? 'Weak signal, ' : '') + '&plusmn;' + acc + ' yds</span>' + off);
  }

  function paint() {
    var el = document.getElementById('gpsPanel');
    if (el) el.innerHTML = inner();
  }

  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function start() {
    if (watchId !== null || !pref() || !cur || document.hidden) return;
    if (!navigator.geolocation) { err = 'This phone can&rsquo;t share its location.'; paint(); return; }
    watchId = navigator.geolocation.watchPosition(function(p) {
      err = '';
      fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
      paint();
    }, function(e) {
      if (e.code === 1) {
        err = 'Location is blocked. Allow it for this app in your phone&rsquo;s settings.';
        stop();
      } // timeouts and lost signal: keep watching, stale fixes hide themselves
      paint();
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }

  // HTML for the hole being drawn; '' when the hole has no mapped green.
  window.gpsPanelHtml = function(course, idx) {
    cur = greenFor(course, idx);
    if (!cur) { stop(); return ''; }
    start();
    return '<div class="gps-panel" id="gpsPanel">' + inner() + '</div>';
  };
  window.gpsTurnOn = function() { pref(true); err = ''; stop(); start(); paint(); };
  window.gpsTurnOff = function() { pref(false); err = ''; fix = null; stop(); paint(); };
  window._gpsTest = { greenFor: greenFor, distances: distances };

  // Save battery: only track while the scorecard is on screen.
  document.addEventListener('visibilitychange', function() { if (document.hidden) stop(); else { start(); paint(); } });
  setInterval(function() { if (cur && pref()) paint(); }, 10000);
})();
