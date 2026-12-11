(() => {
  "use strict";

  const SQRT3 = Math.sqrt(3);
  const G0_RMS = 21.2; // kV/cm rms disruptive gradient of air at NTP
  const FREQ_HZ = 50;

  const WEATHER_PRESETS = {
    fair: { label: "Fair", tempC: 25, pressureCmHg: 76, m0: 0.92, mv: 0.95, rain: false, fog: false },
    humid: { label: "Humid/Fog", tempC: 20, pressureCmHg: 75, m0: 0.82, mv: 0.85, rain: false, fog: true },
    rain: { label: "Rain", tempC: 18, pressureCmHg: 74, m0: 0.72, mv: 0.76, rain: true, fog: true },
    altitude: { label: "High Alt", tempC: 15, pressureCmHg: 60, m0: 0.90, mv: 0.93, rain: false, fog: false }
  };

  // DOM Elements
  const canvas = document.getElementById("coronaCanvas");
  const ctx = canvas.getContext("2d");
  const chartCanvas = document.getElementById("chartCanvas");
  const chartCtx = chartCanvas.getContext("2d");

  const voltageSlider = document.getElementById("voltageSlider");
  const radiusSlider = document.getElementById("radiusSlider");
  const spacingSlider = document.getElementById("spacingSlider");
  const weatherSelect = document.getElementById("weatherSelect");
  const surfaceSlider = document.getElementById("surfaceSlider");

  const voltageReadout = document.getElementById("voltageReadout");
  const radiusReadout = document.getElementById("radiusReadout");
  const spacingReadout = document.getElementById("spacingReadout");
  const deltaReadout = document.getElementById("deltaReadout");
  const surfaceReadout = document.getElementById("surfaceReadout");

  const valVph = document.getElementById("valVph");
  const valVd = document.getElementById("valVd");
  const valVv = document.getElementById("valVv");
  const valEmax = document.getElementById("valEmax");
  const valLossPhase = document.getElementById("valLossPhase");
  const valLossTotal = document.getElementById("valLossTotal");

  const statusBadge = document.getElementById("statusBadge");
  const statusText = document.getElementById("statusText");
  const stressRatioText = document.getElementById("stressRatioText");
  const stressFill = document.getElementById("stressFill");
  const coronaSummary = document.getElementById("coronaSummary");

  const toggleFields = document.getElementById("toggleFields");
  const toggleIons = document.getElementById("toggleIons");
  const toggleLabels = document.getElementById("toggleLabels");

  const playPauseBtn = document.getElementById("playPauseBtn");
  const resetBtn = document.getElementById("resetBtn");
  const recordBtn = document.getElementById("recordBtn");
  const audioBtn = document.getElementById("audioBtn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const clearTableBtn = document.getElementById("clearTableBtn");
  const obsBody = document.getElementById("obsBody");

  // State
  const state = {
    view: "span", // "span" | "cross"
    running: true,
    voltageLine: 330,
    radiusCm: 1.2,
    spacingM: 4.0,
    weatherKey: "fair",
    m0: 0.92,
    showFields: true,
    showIons: true,
    showLabels: true,
    time: 0,
    ions: [],
    raindrops: [],
    observations: []
  };

  // Web Audio API (optional corona sound)
  let audioCtx = null;
  let audioEnabled = false;
  let noiseGain = null;
  let humGain = null;

  function setupAudio() {
    if (audioCtx) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    audioCtx = new AudioContextClass();

    // White noise buffer for corona hiss/crackle
    const bufferSize = audioCtx.sampleRate * 2;
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const spike = Math.random() > 0.996 ? (Math.random() * 2 - 1) * 1.8 : 0;
      data[i] = (Math.random() * 2 - 1) * 0.35 + spike;
    }

    const noiseSrc = audioCtx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    const bandpass = audioCtx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = 3200;
    bandpass.Q.value = 0.7;

    noiseGain = audioCtx.createGain();
    noiseGain.gain.value = 0;

    noiseSrc.connect(bandpass);
    bandpass.connect(noiseGain);
    noiseGain.connect(audioCtx.destination);
    noiseSrc.start();

    // 100 Hz (2x50Hz) corona hum
    const osc = audioCtx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 100;

    const lowpass = audioCtx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 260;

    humGain = audioCtx.createGain();
    humGain.gain.value = 0;

    osc.connect(lowpass);
    lowpass.connect(humGain);
    humGain.connect(audioCtx.destination);
    osc.start();
  }

  function updateAudioLevel(metrics) {
    if (!audioCtx || !noiseGain || !humGain) return;
    if (!audioEnabled || !state.running || metrics.intensity <= 0.02) {
      noiseGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08);
      humGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08);
      return;
    }
    const level = Math.min(1, metrics.intensity);
    noiseGain.gain.setTargetAtTime(0.015 + level * 0.14, audioCtx.currentTime, 0.08);
    humGain.gain.setTargetAtTime(0.004 + level * 0.03, audioCtx.currentTime, 0.08);
  }

  // Physics Calculations (Peek's Formula)
  function computeMetrics(overrideVoltageLine) {
    const vLine = overrideVoltageLine !== undefined ? overrideVoltageLine : state.voltageLine;
    const r = state.radiusCm;
    const Dcm = state.spacingM * 100;
    const weather = WEATHER_PRESETS[state.weatherKey];
    const delta = (3.92 * weather.pressureCmHg) / (273 + weather.tempC);
    const m0 = state.m0;
    const mv = Math.min(1.0, m0 + 0.03);

    const lnRatio = Math.log(Dcm / r);
    const vPh = vLine / SQRT3;
    const eMax = vPh / (r * lnRatio);

    const vdPh = m0 * G0_RMS * delta * r * lnRatio;
    const vdLine = vdPh * SQRT3;

    const vvPh = mv * G0_RMS * delta * r * (1 + 0.301 / Math.sqrt(delta * r)) * lnRatio;
    const vvLine = vvPh * SQRT3;

    const eCrit = m0 * G0_RMS * delta;
    const stressRatio = eMax / eCrit;

    let lossPhase = 0;
    if (vPh > vdPh) {
      lossPhase = (242.2 / delta) * (FREQ_HZ + 25) * Math.sqrt(r / Dcm) * Math.pow(vPh - vdPh, 2) * 1e-5;
    }
    const lossTotal = lossPhase * 3;

    // Normalized visual intensity (0 to 1.5)
    let intensity = 0;
    if (vLine > vdLine) {
      intensity = Math.min(1.6, (vLine - vdLine) / Math.max(40, vvLine - vdLine * 0.55));
    }

    return {
      vLine,
      vPh,
      delta,
      m0,
      eMax,
      eCrit,
      stressRatio,
      vdPh,
      vdLine,
      vvPh,
      vvLine,
      lossPhase,
      lossTotal,
      intensity,
      weather
    };
  }

  function resizeAllCanvases() {
    const dpr = window.devicePixelRatio || 1;
    [canvas, chartCanvas].forEach((c) => {
      const rect = c.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        c.width = Math.round(rect.width * dpr);
        c.height = Math.round(rect.height * dpr);
      }
    });
    notifyParentHeight();
  }

  function updateUI(metrics) {
    voltageReadout.textContent = `${state.voltageLine} kV`;
    radiusReadout.textContent = `${state.radiusCm.toFixed(1)} cm`;
    spacingReadout.textContent = `${state.spacingM.toFixed(1)} m`;
    deltaReadout.textContent = `\u03B4 = ${metrics.delta.toFixed(2)}`;
    surfaceReadout.textContent = state.m0.toFixed(2);

    valVph.textContent = `${metrics.vPh.toFixed(1)} kV`;
    valVd.textContent = `${metrics.vdLine.toFixed(1)} kV`;
    valVv.textContent = `${metrics.vvLine.toFixed(1)} kV`;
    valEmax.textContent = `${metrics.eMax.toFixed(1)} kV/cm`;
    valLossPhase.textContent = `${metrics.lossPhase.toFixed(2)} kW/km`;
    valLossTotal.textContent = `${metrics.lossTotal.toFixed(2)} kW/km`;

    stressRatioText.textContent = `${metrics.stressRatio.toFixed(2)}\u00D7`;
    const pct = Math.min(100, Math.max(4, (metrics.stressRatio / 2.0) * 100));
    stressFill.style.width = `${pct}%`;

    statusBadge.className = "status-badge";
    if (metrics.vLine < metrics.vdLine) {
      statusBadge.classList.add("badge-safe");
      statusText.textContent = "Below Onset (No Corona)";
      coronaSummary.textContent = "Electric field is below dielectric breakdown threshold (Emax < Ecrit). Zero corona loss.";
    } else if (metrics.vLine < metrics.vvLine) {
      statusBadge.classList.add("badge-onset");
      statusText.textContent = "Ionization Onset (Vd < V < Vv)";
      coronaSummary.textContent = "Local air ionization begins near surface irregularities; faint ion drift and initial power loss.";
    } else if (metrics.stressRatio < 1.65) {
      statusBadge.classList.add("badge-visible");
      statusText.textContent = "Visible Corona Glow (V > Vv)";
      coronaSummary.textContent = "Luminous violet-blue corona sheath, crackling hissing noise, ozone (O\u2083) formation, and RFI.";
    } else {
      statusBadge.classList.add("badge-severe");
      statusText.textContent = "Severe Corona Discharge";
      coronaSummary.textContent = "Intense brush streamers and heavy corona power loss. Larger or bundled conductors recommended.";
    }

    updateAudioLevel(metrics);
    drawLossChart(metrics);
  }

  // Span View Drawing
  function drawTower(x, baseY, topY) {
    ctx.save();
    ctx.strokeStyle = "#4b6280";
    ctx.lineWidth = 2;

    const halfBase = 24;
    const halfTop = 8;

    // Main legs
    ctx.beginPath();
    ctx.moveTo(x - halfBase, baseY);
    ctx.lineTo(x - halfTop, topY);
    ctx.lineTo(x + halfTop, topY);
    ctx.lineTo(x + halfBase, baseY);
    ctx.stroke();

    // Cross bracing
    const levels = 6;
    for (let i = 0; i < levels; i++) {
      const t1 = i / levels;
      const t2 = (i + 1) / levels;
      const y1 = baseY - t1 * (baseY - topY);
      const y2 = baseY - t2 * (baseY - topY);
      const w1 = halfBase + (halfTop - halfBase) * t1;
      const w2 = halfBase + (halfTop - halfBase) * t2;

      ctx.beginPath();
      ctx.moveTo(x - w1, y1);
      ctx.lineTo(x + w2, y2);
      ctx.moveTo(x + w1, y1);
      ctx.lineTo(x - w2, y2);
      ctx.moveTo(x - w2, y2);
      ctx.lineTo(x + w2, y2);
      ctx.stroke();
    }

    // Cross-arms for 3 phases
    const armYs = [topY + 26, topY + 62, topY + 98];
    const armHalfW = [28, 36, 32];
    armYs.forEach((ay, idx) => {
      const hw = armHalfW[idx];
      ctx.beginPath();
      ctx.moveTo(x - hw, ay);
      ctx.lineTo(x + hw, ay);
      ctx.stroke();

      // Suspension insulator string
      const side = idx === 1 ? 1 : -1;
      const ix = x + side * (hw - 4);
      ctx.strokeStyle = "#8da6c2";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ix, ay);
      ctx.lineTo(ix, ay + 14);
      ctx.stroke();

      ctx.fillStyle = "#94b8d8";
      for (let d = 3; d <= 12; d += 4) {
        ctx.fillRect(ix - 4, ay + d, 8, 2);
      }
      ctx.strokeStyle = "#4b6280";
      ctx.lineWidth = 2;
    });

    ctx.restore();
  }

  function catenaryY(x, x1, x2, yAttach, sag) {
    const t = (x - x1) / (x2 - x1);
    return yAttach + 4 * sag * t * (1 - t);
  }

  function drawStreamerBranch(x, y, angle, length, alpha, depth) {
    if (depth <= 0 || length < 4) return;
    const x2 = x + Math.cos(angle) * length;
    const y2 = y + Math.sin(angle) * length;
    ctx.strokeStyle = `rgba(175, 130, 255, ${alpha})`;
    ctx.lineWidth = Math.max(0.7, depth * 0.75);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if (Math.random() > 0.35) {
      drawStreamerBranch(x2, y2, angle + (Math.random() - 0.5) * 0.9, length * 0.65, alpha * 0.78, depth - 1);
    }
    if (depth === 2 && Math.random() > 0.5) {
      drawStreamerBranch(x2, y2, angle + (Math.random() - 0.5) * 1.2, length * 0.55, alpha * 0.65, depth - 1);
    }
  }

  function drawSpanView(w, h, metrics) {
    const leftTowerX = Math.max(70, w * 0.12);
    const rightTowerX = Math.min(w - 70, w * 0.88);
    const groundY = h - 24;
    const towerTopY = 44;

    // Ground horizon
    ctx.fillStyle = "#08121f";
    ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = "rgba(100, 145, 195, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(w, groundY);
    ctx.stroke();

    // Fog tint if humid/rain
    if (metrics.weather.fog) {
      const fogGrad = ctx.createLinearGradient(0, 0, 0, h);
      fogGrad.addColorStop(0, "rgba(148, 163, 184, 0.08)");
      fogGrad.addColorStop(1, "rgba(148, 163, 184, 0.16)");
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, 0, w, h);
    }

    drawTower(leftTowerX, groundY, towerTopY);
    drawTower(rightTowerX, groundY, towerTopY);

    // Phase attachment points (affected slightly by spacing slider visually)
    const spacingOffset = (state.spacingM - 2) * 2.2;
    const phases = [
      { label: "Phase R", y: towerTopY + 40, xOff: -24 },
      { label: "Phase Y", y: towerTopY + 76 + spacingOffset * 0.4, xOff: 32 },
      { label: "Phase B", y: towerTopY + 112 + spacingOffset, xOff: -28 }
    ];

    const sag = 26 + (state.spacingM - 2) * 1.2;
    const conductorThick = Math.max(2.2, Math.min(6, state.radiusCm * 2.1));

    // Electric field lines around conductors (if enabled)
    if (state.showFields) {
      ctx.save();
      const fieldAlpha = Math.min(0.38, 0.08 + metrics.stressRatio * 0.14);
      ctx.strokeStyle = `rgba(56, 189, 248, ${fieldAlpha})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      phases.forEach((ph) => {
        const x1 = leftTowerX + ph.xOff;
        const x2 = rightTowerX + ph.xOff;
        const midX = (x1 + x2) / 2;
        const midY = catenaryY(midX, x1, x2, ph.y, sag);
        for (let rRing = 18; rRing <= 46; rRing += 14) {
          ctx.beginPath();
          ctx.ellipse(midX, midY, (x2 - x1) * 0.42, rRing, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      });
      ctx.restore();
    }

    // Draw each phase conductor + corona sheath
    phases.forEach((ph, pIdx) => {
      const x1 = leftTowerX + ph.xOff;
      const x2 = rightTowerX + ph.xOff;

      // Corona glow sheath along the catenary
      if (metrics.intensity > 0.02) {
        const pulse = 0.88 + 0.12 * Math.sin(state.time * 0.16 + pIdx * 2.1);
        const glowWidth = conductorThick + 8 + metrics.intensity * 26 * pulse;

        ctx.save();
        ctx.lineCap = "round";
        // Outer violet halo
        ctx.strokeStyle = `rgba(124, 58, 237, ${Math.min(0.42, 0.12 + metrics.intensity * 0.26)})`;
        ctx.lineWidth = glowWidth * 1.45;
        ctx.shadowColor = "#8b5cf6";
        ctx.shadowBlur = 14 + metrics.intensity * 18;
        ctx.beginPath();
        for (let px = x1; px <= x2; px += 12) {
          const py = catenaryY(px, x1, x2, ph.y, sag);
          if (px === x1) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // Inner bright blue-violet ionization sheath
        ctx.strokeStyle = `rgba(147, 197, 253, ${Math.min(0.75, 0.18 + metrics.intensity * 0.45)})`;
        ctx.lineWidth = conductorThick + 3 + metrics.intensity * 8;
        ctx.stroke();
        ctx.restore();
      }

      // Metallic ACSR conductor
      ctx.save();
      ctx.strokeStyle = "#e2ebf5";
      ctx.lineWidth = conductorThick;
      ctx.beginPath();
      for (let px = x1; px <= x2; px += 8) {
        const py = catenaryY(px, x1, x2, ph.y, sag);
        if (px === x1) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      // Streamer / brush discharges when V > Vv or high intensity
      if (state.running && metrics.vLine >= metrics.vdLine) {
        const streamerCount = metrics.vLine >= metrics.vvLine
          ? Math.floor(3 + metrics.intensity * 7)
          : Math.floor(1 + metrics.intensity * 2);

        for (let s = 0; s < streamerCount; s++) {
          if (Math.random() > 0.55) continue;
          const sx = x1 + 20 + Math.random() * (x2 - x1 - 40);
          const sy = catenaryY(sx, x1, x2, ph.y, sag);
          const dir = (Math.random() > 0.5 ? -1 : 1) * (Math.PI / 2 + (Math.random() - 0.5) * 0.9);
          const len = 8 + metrics.intensity * 18 * Math.random();
          drawStreamerBranch(sx, sy, dir, len, 0.78, 2);
        }
      }

      // Spawn radial ions
      if (state.running && state.showIons && metrics.intensity > 0.03) {
        const spawnCount = Math.ceil(metrics.intensity * 2.5);
        for (let k = 0; k < spawnCount; k++) {
          if (state.ions.length > 260) break;
          const sx = x1 + 16 + Math.random() * (x2 - x1 - 32);
          const sy = catenaryY(sx, x1, x2, ph.y, sag);
          const angle = (Math.random() > 0.5 ? -1 : 1) * (Math.PI / 2 + (Math.random() - 0.5) * 1.1);
          const speed = 0.4 + Math.random() * (0.9 + metrics.intensity * 1.4);
          state.ions.push({
            x: sx,
            y: sy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 32 + Math.random() * 28,
            maxLife: 60,
            positive: Math.random() > 0.5
          });
        }
      }

      if (state.showLabels) {
        ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
        ctx.font = "11px Segoe UI, sans-serif";
        ctx.fillText(ph.label, rightTowerX + ph.xOff + 10, ph.y + 4);
      }
    });

    // Rain animation
    if (metrics.weather.rain) {
      ctx.save();
      ctx.strokeStyle = "rgba(148, 197, 255, 0.35)";
      ctx.lineWidth = 1;
      if (state.raindrops.length < 90) {
        for (let i = 0; i < 6; i++) {
          state.raindrops.push({ x: Math.random() * w, y: Math.random() * -40, v: 6 + Math.random() * 4 });
        }
      }
      state.raindrops.forEach((d) => {
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2, d.y + 10);
        ctx.stroke();
        if (state.running) {
          d.y += d.v;
          d.x -= 1.2;
          if (d.y > h) {
            d.y = -12;
            d.x = Math.random() * (w + 40);
          }
        }
      });
      ctx.restore();
    }

    if (state.showLabels) {
      ctx.fillStyle = "rgba(203, 213, 225, 0.88)";
      ctx.font = "12px Segoe UI, sans-serif";
      ctx.fillText(
        `3-Phase Overhead Line  |  V_L = ${state.voltageLine} kV  |  r = ${state.radiusCm.toFixed(1)} cm  |  D = ${state.spacingM.toFixed(1)} m`,
        14,
        h - 8
      );
    }
  }

  // Cross-Section Field View Drawing
  function drawCrossSectionView(w, h, metrics) {
    const cx = w / 2;
    const cy = h / 2;
    const condRadiusPx = 14 + state.radiusCm * 10;

    // Equipotential rings & radial field lines
    if (state.showFields) {
      ctx.save();
      const ringAlpha = Math.min(0.45, 0.12 + metrics.stressRatio * 0.18);
      for (let r = condRadiusPx + 22; r < Math.min(w, h) * 0.48; r += 26) {
        ctx.strokeStyle = `rgba(56, 189, 248, ${ringAlpha * (1 - r / (Math.min(w, h) * 0.52))})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Radial field lines
      const numRays = 16;
      for (let i = 0; i < numRays; i++) {
        const ang = (i / numRays) * Math.PI * 2;
        const rStart = condRadiusPx + 2;
        const rEnd = Math.min(w, h) * 0.45;
        ctx.strokeStyle = `rgba(96, 165, 250, ${0.15 + Math.min(0.35, metrics.stressRatio * 0.18)})`;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * rStart, cy + Math.sin(ang) * rStart);
        ctx.lineTo(cx + Math.cos(ang) * rEnd, cy + Math.sin(ang) * rEnd);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Corona Plasma Sheath
    if (metrics.intensity > 0.02) {
      const pulse = 0.92 + 0.08 * Math.sin(state.time * 0.18);
      const sheathR = condRadiusPx + (14 + metrics.intensity * 68) * pulse;
      const grad = ctx.createRadialGradient(cx, cy, condRadiusPx * 0.85, cx, cy, sheathR);
      grad.addColorStop(0, `rgba(165, 180, 252, ${Math.min(0.88, 0.25 + metrics.intensity * 0.5)})`);
      grad.addColorStop(0.45, `rgba(124, 58, 237, ${Math.min(0.55, 0.15 + metrics.intensity * 0.35)})`);
      grad.addColorStop(1, "rgba(76, 29, 149, 0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, sheathR, 0, Math.PI * 2);
      ctx.fill();

      // Streamers radiating outward
      if (state.running && metrics.vLine >= metrics.vdLine) {
        const count = Math.floor(4 + metrics.intensity * 10);
        for (let i = 0; i < count; i++) {
          if (Math.random() > 0.5) continue;
          const ang = Math.random() * Math.PI * 2;
          const sx = cx + Math.cos(ang) * condRadiusPx;
          const sy = cy + Math.sin(ang) * condRadiusPx;
          drawStreamerBranch(sx, sy, ang, 10 + metrics.intensity * 26, 0.85, 2);
        }
      }

      // Spawn radial ions
      if (state.running && state.showIons) {
        const spawnCount = Math.ceil(metrics.intensity * 3);
        for (let k = 0; k < spawnCount; k++) {
          if (state.ions.length > 260) break;
          const ang = Math.random() * Math.PI * 2;
          const speed = 0.8 + Math.random() * (1.2 + metrics.intensity * 1.8);
          state.ions.push({
            x: cx + Math.cos(ang) * (condRadiusPx + 3),
            y: cy + Math.sin(ang) * (condRadiusPx + 3),
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            life: 40 + Math.random() * 35,
            maxLife: 75,
            positive: Math.random() > 0.5
          });
        }
      }
    }

    // Stranded Conductor Cross-Section
    ctx.save();
    const bodyGrad = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, condRadiusPx);
    bodyGrad.addColorStop(0, "#f8fafc");
    bodyGrad.addColorStop(0.7, "#cbd5e1");
    bodyGrad.addColorStop(1, "#64748b");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, condRadiusPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner steel core & aluminum strand circles (visual cue for ACSR)
    ctx.fillStyle = "#475569";
    ctx.beginPath();
    ctx.arc(cx, cy, condRadiusPx * 0.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(51, 65, 85, 0.45)";
    ctx.lineWidth = 1;
    const strandCount = 12;
    for (let i = 0; i < strandCount; i++) {
      const a = (i / strandCount) * Math.PI * 2;
      const sr = condRadiusPx * 0.72;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * sr, cy + Math.sin(a) * sr, condRadiusPx * 0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (state.showLabels) {
      ctx.fillStyle = "rgba(226, 232, 240, 0.9)";
      ctx.font = "12px Segoe UI, sans-serif";
      ctx.fillText(`Conductor Radius r = ${state.radiusCm.toFixed(1)} cm`, 14, h - 26);
      ctx.fillText(`Surface Electric Field Emax = ${metrics.eMax.toFixed(1)} kV/cm  (Breakdown = ${metrics.eCrit.toFixed(1)} kV/cm)`, 14, h - 9);
    }
  }

  function renderIons(w, h) {
    if (!state.showIons) {
      state.ions = [];
      return;
    }
    for (let i = state.ions.length - 1; i >= 0; i--) {
      const p = state.ions[i];
      if (state.running) {
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 1;
      }
      if (p.life <= 0 || p.x < 0 || p.x > w || p.y < 0 || p.y > h) {
        state.ions.splice(i, 1);
        continue;
      }
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.positive
        ? `rgba(196, 181, 253, ${alpha})`
        : `rgba(96, 165, 250, ${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawScene() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    if (w <= 0 || h <= 0) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle engineering grid
    ctx.strokeStyle = "rgba(148, 197, 255, 0.05)";
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 36) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 36) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const metrics = computeMetrics();

    if (state.view === "span") {
      drawSpanView(w, h, metrics);
    } else {
      drawCrossSectionView(w, h, metrics);
    }

    renderIons(w, h);
    ctx.restore();
  }

  // Peek's Power Loss Chart
  function drawLossChart(currentMetrics) {
    const dpr = window.devicePixelRatio || 1;
    const w = chartCanvas.width / dpr;
    const h = chartCanvas.height / dpr;
    if (w <= 0 || h <= 0) return;

    const c = chartCtx;
    c.save();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    const pad = { left: 48, right: 16, top: 16, bottom: 32 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const vMin = 50;
    const vMax = 765;
    const samples = [];
    let maxLoss = 10;
    for (let v = vMin; v <= vMax; v += 15) {
      const m = computeMetrics(v);
      samples.push({ v, loss: m.lossPhase });
      if (m.lossPhase > maxLoss) maxLoss = m.lossPhase;
    }
    const yMax = Math.ceil(maxLoss * 1.12 / 10) * 10 || 10;

    const xOf = (v) => pad.left + ((v - vMin) / (vMax - vMin)) * plotW;
    const yOf = (loss) => pad.top + plotH - (loss / yMax) * plotH;

    // Grid
    c.strokeStyle = "#e2e8f0";
    c.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const yy = pad.top + (plotH * i) / 4;
      c.beginPath();
      c.moveTo(pad.left, yy);
      c.lineTo(w - pad.right, yy);
      c.stroke();

      const labelVal = Math.round(yMax * (1 - i / 4));
      c.fillStyle = "#64748b";
      c.font = "10.5px Segoe UI, sans-serif";
      c.textAlign = "right";
      c.fillText(`${labelVal}`, pad.left - 6, yy + 3);
    }

    // X-axis ticks
    c.textAlign = "center";
    [100, 220, 400, 550, 765].forEach((vt) => {
      const xx = xOf(vt);
      c.fillStyle = "#64748b";
      c.fillText(`${vt}`, xx, h - 14);
    });

    // Axes
    c.strokeStyle = "#94a3b8";
    c.beginPath();
    c.moveTo(pad.left, pad.top);
    c.lineTo(pad.left, pad.top + plotH);
    c.lineTo(w - pad.right, pad.top + plotH);
    c.stroke();

    // Axis titles
    c.fillStyle = "#475569";
    c.font = "11px Segoe UI, sans-serif";
    c.textAlign = "center";
    c.fillText("Applied Line Voltage (kV)", pad.left + plotW / 2, h - 2);

    c.save();
    c.translate(12, pad.top + plotH / 2);
    c.rotate(-Math.PI / 2);
    c.fillText("Loss (kW/km/ph)", 0, 0);
    c.restore();

    // Vd & Vv vertical markers
    const drawMarker = (vVal, color, text) => {
      if (vVal < vMin || vVal > vMax) return;
      const mx = xOf(vVal);
      c.save();
      c.strokeStyle = color;
      c.setLineDash([4, 3]);
      c.beginPath();
      c.moveTo(mx, pad.top);
      c.lineTo(mx, pad.top + plotH);
      c.stroke();
      c.fillStyle = color;
      c.font = "bold 10.5px Segoe UI, sans-serif";
      c.fillText(text, mx + 2, pad.top + 11);
      c.restore();
    };
    drawMarker(currentMetrics.vdLine, "#0284c7", "Vd");
    drawMarker(currentMetrics.vvLine, "#7c3aed", "Vv");

    // Curve
    c.strokeStyle = "#2c7bb6";
    c.lineWidth = 2.2;
    c.beginPath();
    samples.forEach((pt, idx) => {
      const px = xOf(pt.v);
      const py = yOf(pt.loss);
      if (idx === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    });
    c.stroke();

    // Current operating point dot
    const curX = xOf(currentMetrics.vLine);
    const curY = yOf(currentMetrics.lossPhase);
    c.fillStyle = "#f26522";
    c.beginPath();
    c.arc(curX, curY, 5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 1.5;
    c.stroke();

    c.restore();
  }

  // Observation Table Rendering
  function renderObservations() {
    if (state.observations.length === 0) {
      obsBody.innerHTML = `<tr class="empty-row"><td colspan="9">Click <strong>+ Record Reading</strong> to log observations during your experiment.</td></tr>`;
      return;
    }
    obsBody.innerHTML = state.observations
      .map(
        (row, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${row.vLine}</td>
        <td>${row.radiusCm.toFixed(1)}</td>
        <td>${row.spacingM.toFixed(1)}</td>
        <td>${row.weather}</td>
        <td>${row.vdLine.toFixed(1)}</td>
        <td>${row.vvLine.toFixed(1)}</td>
        <td>${row.eMax.toFixed(1)}</td>
        <td>${row.lossPhase.toFixed(2)}</td>
      </tr>`
      )
      .join("");
    notifyParentHeight();
  }

  function notifyParentHeight() {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage(
          { type: "vl-sim-resize", height: document.documentElement.scrollHeight },
          "*"
        );
      } catch (_) {
        // Ignore cross-origin restrictions if any
      }
    }
  }

  // Event Listeners
  function syncFromControls() {
    state.voltageLine = Number(voltageSlider.value);
    state.radiusCm = Number(radiusSlider.value);
    state.spacingM = Number(spacingSlider.value);
    state.m0 = Number(surfaceSlider.value);
    const metrics = computeMetrics();
    updateUI(metrics);
    drawScene();
  }

  voltageSlider.addEventListener("input", syncFromControls);
  radiusSlider.addEventListener("input", syncFromControls);
  spacingSlider.addEventListener("input", syncFromControls);
  surfaceSlider.addEventListener("input", syncFromControls);

  weatherSelect.addEventListener("change", () => {
    state.weatherKey = weatherSelect.value;
    const preset = WEATHER_PRESETS[state.weatherKey];
    state.m0 = preset.m0;
    surfaceSlider.value = preset.m0.toFixed(2);
    state.raindrops = [];
    syncFromControls();
  });

  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      voltageSlider.value = btn.dataset.voltage;
      syncFromControls();
    });
  });

  document.querySelectorAll(".view-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".view-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.view = btn.dataset.view;
      state.ions = [];
      drawScene();
    });
  });

  toggleFields.addEventListener("change", () => {
    state.showFields = toggleFields.checked;
    drawScene();
  });

  toggleIons.addEventListener("change", () => {
    state.showIons = toggleIons.checked;
    drawScene();
  });

  toggleLabels.addEventListener("change", () => {
    state.showLabels = toggleLabels.checked;
    drawScene();
  });

  playPauseBtn.addEventListener("click", () => {
    state.running = !state.running;
    playPauseBtn.textContent = state.running ? "Pause" : "Resume";
    updateAudioLevel(computeMetrics());
  });

  resetBtn.addEventListener("click", () => {
    state.voltageLine = 330;
    state.radiusCm = 1.2;
    state.spacingM = 4.0;
    state.weatherKey = "fair";
    state.m0 = 0.92;
    state.ions = [];
    state.raindrops = [];
    state.running = true;

    voltageSlider.value = 330;
    radiusSlider.value = 1.2;
    spacingSlider.value = 4.0;
    weatherSelect.value = "fair";
    surfaceSlider.value = 0.92;
    playPauseBtn.textContent = "Pause";

    syncFromControls();
  });

  audioBtn.addEventListener("click", () => {
    setupAudio();
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    audioEnabled = !audioEnabled;
    audioBtn.classList.toggle("active", audioEnabled);
    audioBtn.innerHTML = audioEnabled ? "&#128266; Audio: On" : "&#128264; Audio: Off";
    updateAudioLevel(computeMetrics());
  });

  recordBtn.addEventListener("click", () => {
    const m = computeMetrics();
    state.observations.push({
      vLine: m.vLine,
      radiusCm: state.radiusCm,
      spacingM: state.spacingM,
      weather: m.weather.label,
      vdLine: m.vdLine,
      vvLine: m.vvLine,
      eMax: m.eMax,
      lossPhase: m.lossPhase
    });
    renderObservations();
  });

  clearTableBtn.addEventListener("click", () => {
    state.observations = [];
    renderObservations();
  });

  exportCsvBtn.addEventListener("click", () => {
    if (state.observations.length === 0) return;
    const header = "SNo,LineVoltage_kV,Radius_cm,Spacing_m,Weather,Vd_kV,Vv_kV,Emax_kV_cm,LossPerPhase_kW_km\n";
    const rows = state.observations
      .map(
        (r, i) =>
          `${i + 1},${r.vLine},${r.radiusCm.toFixed(1)},${r.spacingM.toFixed(1)},${r.weather},${r.vdLine.toFixed(1)},${r.vvLine.toFixed(1)},${r.eMax.toFixed(2)},${r.lossPhase.toFixed(3)}`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "corona_discharge_observations.csv";
    a.click();
    URL.revokeObjectURL(url);
  });

  function handleResize() {
    resizeAllCanvases();
    const metrics = computeMetrics();
    drawLossChart(metrics);
    drawScene();
  }

  window.addEventListener("resize", handleResize);

  window.addEventListener("message", (event) => {
    if (event.data && event.data.type === "vl-parent-visible") {
      handleResize();
    }
  });

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => handleResize());
    ro.observe(canvas);
    ro.observe(chartCanvas);
  }

  // Animation Loop
  function tick() {
    if (state.running) {
      state.time += 1;
      drawScene();
    }
    requestAnimationFrame(tick);
  }

  // Init
  resizeAllCanvases();
  syncFromControls();
  renderObservations();
  requestAnimationFrame(tick);
})();
