(() => {
  "use strict";

  const FALLBACK_QUIZZES = {
    pretest: [
      {
        question: "What physical phenomenon is primarily responsible for corona discharge around a high-voltage transmission conductor?",
        answers: {
          a: "Magnetic hysteresis in the conductor core",
          b: "Ionization of the surrounding air due to high electric field intensity",
          c: "Joule heating from excessive load current",
          d: "Mechanical vibration of transmission towers"
        },
        correctAnswer: "b",
        explanation: "Corona occurs when the electric field gradient near the conductor exceeds the dielectric breakdown strength of air, causing air ionization."
      },
      {
        question: "At normal temperature and pressure (25°C, 76 cm Hg), what is the approximate rms disruptive critical electric field strength of air (g₀)?",
        answers: {
          a: "5.5 kV/cm",
          b: "10.0 kV/cm",
          c: "21.2 kV/cm",
          d: "50.0 kV/cm"
        },
        correctAnswer: "c",
        explanation: "The peak breakdown strength of air at NTP is ~30 kV/cm, which corresponds to 30 / √2 ≈ 21.2 kV/cm rms."
      },
      {
        question: "Which color is characteristically observed in a visible corona glow in air?",
        answers: {
          a: "Bright yellow-orange",
          b: "Violet-blue",
          c: "Deep crimson red",
          d: "Pure green"
        },
        correctAnswer: "b",
        explanation: "Excited nitrogen molecules in air emit photons predominantly in the violet and ultraviolet spectrum, giving a violet-blue glow."
      },
      {
        question: "Which gas is chemically produced in the air around a conductor undergoing corona discharge?",
        answers: {
          a: "Carbon monoxide (CO)",
          b: "Methane (CH₄)",
          c: "Ozone (O₃)",
          d: "Argon (Ar)"
        },
        correctAnswer: "c",
        explanation: "Ionization and dissociation of oxygen molecules lead to the formation of ozone (O₃), recognizable by its pungent smell."
      },
      {
        question: "In overhead transmission lines, how does the surface electric field gradient vary if the conductor radius is increased while keeping voltage and spacing fixed?",
        answers: {
          a: "It decreases, reducing the tendency for corona",
          b: "It increases, worsening corona",
          c: "It remains completely unchanged",
          d: "It becomes zero immediately"
        },
        correctAnswer: "a",
        explanation: "Because E_max = V_ph / (r ln(D/r)), increasing conductor radius r reduces the surface electric field intensity."
      }
    ],
    posttest: [
      {
        question: "How does Visual Critical Voltage (V_v) compare to Disruptive Critical Voltage (V_d) for a given transmission conductor?",
        answers: {
          a: "V_v is always less than V_d",
          b: "V_v is equal to V_d",
          c: "V_v is greater than V_d",
          d: "V_v is independent of conductor radius"
        },
        correctAnswer: "c",
        explanation: "Ionization must extend over a finite radial energy distance from the conductor surface before a visible luminous corona sheath forms, so V_v > V_d."
      },
      {
        question: "According to Peek's empirical formula, how does corona power loss (P) depend on the excess phase voltage (V_ph - V_d)?",
        answers: {
          a: "Linearly proportional to (V_ph - V_d)",
          b: "Proportional to (V_ph - V_d)²",
          c: "Inversely proportional to (V_ph - V_d)",
          d: "Proportional to √(V_ph - V_d)"
        },
        correctAnswer: "b",
        explanation: "Peek's formula shows P ∝ (V_ph - V_d)², so corona loss rises rapidly once the voltage exceeds the disruptive critical voltage."
      },
      {
        question: "What happens to the disruptive critical voltage (V_d) and corona power loss during rainy or foggy weather compared to fair weather?",
        answers: {
          a: "V_d increases and corona loss decreases",
          b: "V_d decreases and corona loss increases significantly",
          c: "Both V_d and corona loss remain unchanged",
          d: "Corona completely stops during rain"
        },
        correctAnswer: "b",
        explanation: "Water droplets on the conductor surface create sharp local field concentrations (lowering m₀ to ~0.72–0.80), which lowers V_d and increases corona power loss."
      },
      {
        question: "Why are bundled conductors (multiple sub-conductors per phase) used on EHV lines (e.g., 400 kV and 765 kV)?",
        answers: {
          a: "To decrease the effective radius and increase corona glow",
          b: "To increase the effective geometric mean radius (GMR), reduce surface electric field, and raise V_d",
          c: "To increase skin effect and inductive reactance",
          d: "To eliminate the need for tower insulators"
        },
        correctAnswer: "b",
        explanation: "Bundling increases the effective radius of the phase conductor, lowering the surface electric field gradient and minimizing corona loss and radio interference."
      },
      {
        question: "If the air density factor (δ) decreases at high altitude (lower atmospheric pressure), what is the effect on corona onset?",
        answers: {
          a: "Disruptive critical voltage V_d decreases, making corona occur at a lower voltage",
          b: "Disruptive critical voltage V_d increases",
          c: "Air becomes a perfect insulator",
          d: "Frequency doubles automatically"
        },
        correctAnswer: "a",
        explanation: "Since V_d is directly proportional to δ, lower air density at high altitudes reduces the breakdown strength of air and lowers V_d."
      }
    ]
  };

  const VALID_TABS = new Set([
    "aim",
    "theory",
    "pretest",
    "procedure",
    "simulation",
    "posttest",
    "references",
    "feedback"
  ]);

  const sidebar = document.getElementById("vlSidebar");
  const menuToggle = document.getElementById("menuToggle");
  const fullscreenSimBtn = document.getElementById("fullscreenSimBtn");
  const simWrapper = document.querySelector(".sim-wrapper");

  function activateTab(tabName) {
    const target = VALID_TABS.has(tabName) ? tabName : "aim";

    document.querySelectorAll(".vl-nav-link").forEach((link) => {
      link.classList.toggle("active", link.dataset.tab === target);
    });

    document.querySelectorAll(".vl-tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${target}`);
    });

    if (window.location.hash !== `#${target}`) {
      try {
        history.replaceState(null, "", `#${target}`);
      } catch (_) {
        window.location.hash = `#${target}`;
      }
    }

    // Trigger canvas resize when simulation tab becomes visible
    if (target === "simulation") {
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 40);
    }
  }

  // Sidebar & Breadcrumb clicks
  document.querySelectorAll("[data-tab]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      activateTab(el.dataset.tab);
    });
  });

  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activateTab(btn.dataset.goto);
    });
  });

  // Hamburger toggle
  menuToggle.addEventListener("click", () => {
    const collapsed = sidebar.classList.toggle("collapsed");
    menuToggle.setAttribute("aria-expanded", String(!collapsed));
  });

  // Fullscreen toggle for simulation workbench
  if (fullscreenSimBtn && simWrapper) {
    fullscreenSimBtn.addEventListener("click", () => {
      if (!document.fullscreenElement && simWrapper.requestFullscreen) {
        simWrapper.requestFullscreen().catch(() => {});
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    });
  }

  // Render Quizzes (reads JSON over HTTP if available, falls back seamlessly on file://)
  async function loadQuiz(name, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    let questions = FALLBACK_QUIZZES[name];
    if (window.location.protocol !== "file:") {
      try {
        const resp = await fetch(`../${name}.json`);
        if (resp.ok) {
          const json = await resp.json();
          if (Array.isArray(json.questions) && json.questions.length > 0) {
            questions = json.questions;
          }
        }
      } catch (_) {
        // Fallback already loaded
      }
    }

    container.innerHTML = "";

    questions.forEach((q, idx) => {
      const card = document.createElement("div");
      card.className = "quiz-card";

      const qText = document.createElement("div");
      qText.className = "quiz-q";
      qText.textContent = `${idx + 1}. ${q.question}`;
      card.appendChild(qText);

      const optList = document.createElement("div");
      optList.className = "quiz-options";

      Object.entries(q.answers).forEach(([key, label]) => {
        const optLabel = document.createElement("label");
        optLabel.className = "quiz-option";
        optLabel.dataset.key = key;

        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = `${name}-q-${idx}`;
        radio.value = key;

        const span = document.createElement("span");
        span.textContent = `${key.toUpperCase()}. ${label}`;

        optLabel.appendChild(radio);
        optLabel.appendChild(span);
        optList.appendChild(optLabel);
      });

      card.appendChild(optList);

      const exp = document.createElement("div");
      exp.className = "quiz-explanation";
      exp.hidden = true;
      exp.textContent = q.explanation || "";
      card.appendChild(exp);

      container.appendChild(card);
    });

    const footer = document.createElement("div");
    footer.className = "quiz-footer";

    const submitBtn = document.createElement("button");
    submitBtn.type = "button";
    submitBtn.className = "cta-btn";
    submitBtn.textContent = "Submit Answers";

    const resetQuizBtn = document.createElement("button");
    resetQuizBtn.type = "button";
    resetQuizBtn.className = "cta-btn secondary";
    resetQuizBtn.textContent = "Reset";

    const scoreSpan = document.createElement("span");
    scoreSpan.className = "quiz-score";

    submitBtn.addEventListener("click", () => {
      let score = 0;
      const cards = container.querySelectorAll(".quiz-card");
      questions.forEach((q, idx) => {
        const card = cards[idx];
        const selected = card.querySelector(`input[name="${name}-q-${idx}"]:checked`);
        const chosenKey = selected ? selected.value : null;

        card.querySelectorAll(".quiz-option").forEach((opt) => {
          opt.classList.remove("correct", "incorrect");
          if (opt.dataset.key === q.correctAnswer) {
            opt.classList.add("correct");
          } else if (chosenKey && opt.dataset.key === chosenKey && chosenKey !== q.correctAnswer) {
            opt.classList.add("incorrect");
          }
        });

        if (chosenKey === q.correctAnswer) score += 1;
        const exp = card.querySelector(".quiz-explanation");
        if (exp && exp.textContent) exp.hidden = false;
      });
      scoreSpan.textContent = `Score: ${score} / ${questions.length}`;
    });

    resetQuizBtn.addEventListener("click", () => {
      container.querySelectorAll("input[type='radio']").forEach((r) => {
        r.checked = false;
      });
      container.querySelectorAll(".quiz-option").forEach((opt) => {
        opt.classList.remove("correct", "incorrect");
      });
      container.querySelectorAll(".quiz-explanation").forEach((exp) => {
        exp.hidden = true;
      });
      scoreSpan.textContent = "";
    });

    footer.appendChild(submitBtn);
    footer.appendChild(resetQuizBtn);
    footer.appendChild(scoreSpan);
    container.appendChild(footer);
  }

  // Feedback Form
  const feedbackForm = document.getElementById("feedbackForm");
  const feedbackThanks = document.getElementById("feedbackThanks");
  if (feedbackForm) {
    feedbackForm.addEventListener("submit", (e) => {
      e.preventDefault();
      feedbackThanks.hidden = false;
      feedbackForm.reset();
    });
  }

  // Init
  loadQuiz("pretest", "pretest-container");
  loadQuiz("posttest", "posttest-container");

  const initialHash = window.location.hash.replace("#", "").toLowerCase();
  activateTab(VALID_TABS.has(initialHash) ? initialHash : "aim");
})();
