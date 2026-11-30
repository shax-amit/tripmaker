# Diagrams (PlantUML)

| File | Diagram | Source in docs |
|---|---|---|
| `01_system_flow.puml` | End-to-end workflow (activity diagram) | Architecture.md §1.1 |
| `02_agent_sequence.puml` | Agent invocation and replanning (sequence diagram) | Architecture.md §1.2, §4.2 |
| `03_orchestrator_states.puml` | Orchestrator state machine, aligned with the `OrchestratorPhase` enum | Architecture.md §4.1, §5.1 |
| `04_components.puml` | Components and external services | Architecture.md §2, Tools_and_APIs.md |
| `05_data_model.puml` | Core Pydantic data model (class diagram) | Architecture.md §5 |

## Rendering

- **VS Code:** install the *PlantUML* extension (jebbs.plantuml), open a `.puml` file and press `Alt+D` to preview; *Export Current Diagram* saves PNG/SVG. Needs Java (and Graphviz for diagrams 04–05).
- **PyCharm / IntelliJ:** install the *PlantUML Integration* plugin.
- **No install:** paste the file into https://www.plantuml.com/plantuml and download PNG/SVG.
- **Command line:** `java -jar plantuml.jar -tsvg docs/diagrams/*.puml`

Note: the state machine now ends in `SYNTHESIZING` with a `DEGRADED_MODE` flag when replanning hits the limit (PRD §9.2: a partial plan is better than a crash), instead of going to `ERROR` as in the original Mermaid diagram. `DECOMPOSING` was removed because it is not part of the `OrchestratorPhase` enum.
