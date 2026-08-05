# Private Domain Operations

An automated workflow system for private domain content distribution, including AI-powered content generation, material management, and one-click deployment to messaging platforms.

## Project Structure

```
├── private-push/          # Main automation pipeline
│   ├── deploy/            # Web-based deployment panel (Flask + SocketIO)
│   ├── scripts/generate/  # AI content generation (ZhipuAI glm-4-flash)
│   ├── emon/              # RPA task automation (API-based)
│   │   ├── api/           # API scripts for task creation
│   │   └── 素材/          # Material assets (images)
│   └── data/              # Configuration data (links, templates)
│
├── image-generation/      # AI image generation tools
│   ├── 小课包群发图/      # Mini-course broadcast images
│   └── 会员素材/          # Member material images
│   └── 活动海报图/        # Activity-poster generation and composition
│
├── .env.example           # Environment variables template
└── README.md
```

## Features

### Deployment Panel (`private-push/deploy/`)
- One-click content deployment web UI
- Real-time progress via WebSocket
- Template editing with variable highlighting
- AI-powered format adjustment
- Material file management with upload
- Link configuration editor
- Scheduled execution support

### Content Generation (`private-push/scripts/generate/`)
- AI-generated promotional copy (ZhipuAI)
- Theme-based rotation (14 topics cycling)
- Multi-channel output (broadcast, moments, DM)
- Historical deduplication
- Auto-write to spreadsheet

### RPA Automation (`private-push/emon/api/`)
- API-based task creation (no browser needed)
- Broadcast task management
- Material library updates
- Account offline monitoring
- Task stop/start controls

### Image Generation (`image-generation/`)
- AI-powered promotional image generation (ModAI/Doubao)
- Template-based composition
- Batch generation support
- Multiple output formats (broadcast, moments)
- Activity-poster generation and long-poster composition

## Setup

1. Copy `.env.example` to `.env` and fill in your credentials
2. Install dependencies:
   ```bash
   # Python
   pip install -r private-push/requirements.txt

   # Node.js (for emon automation)
   cd private-push/emon && npm install

   # Image generation
   cd image-generation/小课包群发图 && npm install
   cd image-generation/会员素材 && npm install
   ```

3. Start the deployment panel:
   ```bash
   cd private-push/deploy
   python3 deploy_server.py
   ```
   Open http://localhost:5006

## Tech Stack

- **Backend**: Python (Flask + Flask-SocketIO), Node.js
- **AI**: ZhipuAI (glm-4-flash) for text, ModAI (Doubao) for images
- **RPA**: Emon API (HTTP-based task automation)
- **Data**: Excel (openpyxl), Shimo spreadsheet API
- **Frontend**: Vanilla HTML/CSS/JS, Socket.IO

## Workflow

1. **Generate Content** → AI creates promotional text based on theme/template
2. **Write to Spreadsheet** → Content written to cloud spreadsheet
3. **Update Materials** → Upload images to material library
4. **Create Tasks** → Configure broadcast/DM/moments tasks via API
5. **Monitor** → Track execution, handle offline accounts

## Notes

- All sensitive credentials have been removed. See `.env.example`.
- Material images in `emon/素材/` are samples only.
- The `output/` directories (generated images) are git-ignored.
- This is a workflow automation tool, not a standalone product.
