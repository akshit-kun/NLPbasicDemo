# Changelog

## 3.0.0 — rebuilt from scratch
- New language engine (src/nlp): normaliser with slang/filler removal, typo correction, number words and units; longest-phrase lexicon; clause segmentation with ellipsis and coordination; noun-phrase chunking; reference resolution (it / them / the red one / the second chair / LED2 / the book on the table).
- New CAD engine (src/cad): real-world catalogue of 40 objects with support surfaces (table tops, chair seats, shelf levels, container interiors). Exact surface contact (0 cm gap), support tree (moving/resizing/deleting a table carries or drops what is on it), collision-free placement, between/around/facing/under, stacking, rugs that lift furniture.
- New ECAD engine (src/ecad): logical design → automatic breadboard layout with real 2.54 mm strips and jumper wires → netlist → MNA circuit solver. Behaviours compile to a readable non-blocking Arduino sketch and run identically in a virtual Arduino. Buttons, knobs, buzzers, PWM, LED burn-out, logic analyzer.
- New 3D viewport (src/three): procedural, parametric models; Arduino Uno with headers at real pin positions; resistors with correct colour bands; LED glow with bloom; smooth transitions; labels; exports (GLB/STL/OBJ/PNG/INO/BOM/project).
- New UI (src/ui): chat-style assistant with voice input and spoken replies, NLP parse chips, inspector, code view, simulation dashboard, design checks, one-click demos.
- 45 Node tests covering language, spatial reasoning, wiring, simulation and code generation.
- The previous implementation is preserved unchanged in legacy/.
# Changelog

## 2.0.0-legacy (moved to legacy/)
- Merged the React/Vite CADVoice app (UI, properties panel, exports, project files, parametric assemblies) with the trained NLU and real 3D models.
- Replaced the Naive Bayes intent model with a logistic-regression intent classifier and a CRF slot tagger, trained in Python and run in the browser. Intent and entities now feed the existing rule-based executor, which keeps its tested behaviour.
- Added 14 real, openly licensed 3D models (Arduino UNO/Nano/Mega, Raspberry Pi Pico, ESP32 stand-in, ATmega328P, LED, resistor, capacitor, push button, chair, table, sofa, lamp) with licence metadata, fitted to object sizes.
- Added an optional Gemini backup parser on the Vite server. The key stays server-side; answers are restricted to known intents.
- New commands: scale ("make it twice as big"), set value ("set the resistor to 220 ohms"), query the scene, and export by name.
- Tests: legacy rule suite kept; new JS/Python parity tests, backup-parser tests, model integrity tests, quality gates, and a browser smoke test.
- Removed the old `scripts/train_model.py` and `src/intent-model.json`.

## 1.x
- Earlier CADVoice prototype with Naive Bayes intent detection and procedural shapes.
