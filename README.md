# Framework Migration Tool

A comprehensive AI-powered tool for migrating Selenium tests to modern testing frameworks like Playwright and Cypress. This tool leverages local AI models through Ollama to intelligently convert your existing test automation code while maintaining functionality and improving maintainability.

## Features

- **Multi-Framework Support**: Convert Selenium tests to Playwright or Cypress
- **Multi-Language Support**: JavaScript, TypeScript, and Python output
- **AI-Powered Conversion**: Uses Ollama for intelligent code transformation
- **Page Object Analysis**: Identifies reusable page objects and suggests improvements
- **Real-time Progress**: WebSocket-based live updates during conversion
- **Batch Processing**: Handle multiple test files simultaneously
- **Test Environment Setup**: Automatically creates project structure and dependencies
- **Interactive Web Interface**: User-friendly GUI for easy operation

## Prerequisites

### Required Software

1. **Node.js** (v14 or higher)
   - Download from [nodejs.org](https://nodejs.org/)

2. **Ollama** (for AI-powered conversion)
   - Download from [ollama.ai](https://ollama.ai/)
   - Install and ensure it's running on `http://localhost:11434`

3. **Git** (optional, for cloning)
   - Download from [git-scm.com](https://git-scm.com/)

### Recommended Ollama Models

After installing Ollama, pull one of these recommended models:

```bash
# For better performance (requires more RAM)
ollama pull codellama:13b

# For lighter usage
ollama pull codellama:7b

# Alternative models
ollama pull llama2:13b
ollama pull mistral:7b
```

## Installation

### Option 1: Clone from Repository

```bash
# Clone the repository
git clone <repository-url>
cd framework-migration-genai

# Install dependencies
npm install
```

### Option 2: Download and Setup

1. Download and extract the project files
2. Open terminal/command prompt in the project directory
3. Run the installation command:

```bash
npm install
```

## Usage

### 1. Start the Application

```bash
# Start the server
npm start

# For development (with auto-reload)
npm run dev
```

The application will start on `http://localhost:3000`

### 2. Setup Ollama Connection

1. Ensure Ollama is running on your system
2. Open the web interface at `http://localhost:3000`
3. Configure the Ollama URL (default: `http://localhost:11434`)
4. Test the connection and select an AI model

### 3. Convert Your Tests

1. **Upload Test Files**: Select your Selenium test files (supports multiple files)
2. **Choose Target Framework**: Select Playwright or Cypress
3. **Select Language**: Choose JavaScript, TypeScript, or Python
4. **Configure Output**: Specify output directory (optional)
5. **Start Conversion**: Click "Start Migration" and monitor real-time progress

### 4. Review Results

- **Converted Code**: Download the migrated test files
- **Page Object Analysis**: Review suggestions for code organization
- **AI Interactions**: View detailed conversion logs and AI reasoning
- **Test Environment**: Generated project structure with dependencies

## Project Structure

```
framework-migration-genai/
├── backend/
│   └── server.js              # Express server and API endpoints
├── converters/
│   ├── cypress-converter.js   # Cypress conversion logic
│   └── playwright-converter.js # Playwright conversion logic
├── services/
│   └── ollama-service.js      # Ollama AI integration
├── public/
│   ├── index.html             # Web interface
│   └── app.js                 # Frontend JavaScript
├── uploads/                   # Temporary file storage
├── outputs/                   # Generated test projects
├── package.json               # Dependencies and scripts
└── README.md                  # This file
```

## Configuration

### Environment Variables

Create a `.env` file in the root directory (optional):

```env
PORT=3000
OLLAMA_URL=http://localhost:11434
UPLOAD_DIR=./uploads
OUTPUT_DIR=./outputs
```

### Ollama Configuration

- **Default URL**: `http://localhost:11434`
- **Supported Models**: Any Ollama-compatible code generation model
- **Recommended**: CodeLlama, Llama2, Mistral models

## Supported Conversions

### Input Formats
- Selenium WebDriver tests (Java, Python, JavaScript, C#)
- TestNG and JUnit test files
- Page Object Model implementations

### Output Formats

#### Playwright
- **JavaScript**: `.spec.js` files with Playwright API
- **TypeScript**: `.spec.ts` files with type safety
- **Python**: `_test.py` files with pytest integration

#### Cypress
- **JavaScript**: `.cy.js` files with Cypress commands
- **TypeScript**: `.cy.ts` files with Cypress types

## Troubleshooting

### Common Issues

1. **Ollama Connection Failed**
   - Ensure Ollama is installed and running
   - Check if the URL is correct (`http://localhost:11434`)
   - Verify firewall settings

2. **No Models Available**
   - Pull at least one model: `ollama pull codellama:7b`
   - Restart Ollama service
   - Check Ollama logs for errors

3. **Conversion Errors**
   - Ensure input files are valid test files
   - Check file encoding (UTF-8 recommended)
   - Review AI interaction logs for details

4. **Port Already in Use**
   - Change the port in package.json or use environment variable
   - Kill existing processes on port 3000

### Debug Mode

For detailed logging, start the server with:

```bash
DEBUG=* npm start
```

## API Endpoints

- `GET /api/frameworks` - Get supported frameworks and languages
- `POST /api/ollama/connect` - Test Ollama connection
- `GET /api/ollama/models` - List available AI models
- `POST /api/convert` - Start test conversion
- `GET /api/job/:jobId/status` - Check conversion status
- `GET /api/job/:jobId/download` - Download converted files

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

MIT License - see LICENSE file for details

## Support

For issues and questions:
1. Check the troubleshooting section
2. Review Ollama documentation
3. Create an issue in the repository

## Roadmap

- [ ] Support for more testing frameworks (WebdriverIO, Puppeteer)
- [ ] Advanced page object pattern detection
- [ ] Test data migration utilities
- [ ] CI/CD integration templates
- [ ] Cloud AI model support
- [ ] Visual regression testing conversion

---

**Note**: This tool uses AI for code conversion. Always review and test the generated code before using in production environments.