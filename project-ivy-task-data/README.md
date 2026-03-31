# Project Ivy (Offline) Task Data

Small web app to explore the `Project Ivy data dump - final.csv` by:

- **task_id**: pick a task
- **block_label**: choose a block label (dropdown)
- **value_raw**: view formatted output (JSON-aware + Markdown rendering)

## How it loads data

- By default it auto-loads `public/data.csv` (already copied from your CSV).
- You can also upload any compatible CSV via the **Upload CSV** button.

Expected columns:

`task_id`, `current_pipeline_stage`, `template_version`, `block_label`, `block_type`, `value_raw`, `turn`, `block_index`, `block_submitted_at`

## Run locally

```bash
cd "project-ivy-task-data"
npm install
npm run dev
```
