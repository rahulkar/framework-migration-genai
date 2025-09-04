const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs-extra');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { spawn } = require('child_process');
const { Server } = require('socket.io');
const http = require('http');
const OllamaService = require('../services/ollama-service');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../uploads');
    fs.ensureDirSync(uploadDir);
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}-${file.originalname}`;
    cb(null, uniqueName);
  }
});

const upload = multer({ 
  storage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/json' || file.originalname.endsWith('.ndjson')) {
      cb(null, true);
    } else {
      cb(new Error('Only JSON and NDJSON files are allowed'), false);
    }
  }
});

// Store conversion jobs
const conversionJobs = new Map();

// Initialize Ollama service
const ollamaService = new OllamaService();

// Helper function to scan project for existing page objects
async function scanProjectForPageObjects(projectPath) {
  try {
    const pageObjectFiles = [];
    const commonPageObjectPatterns = [
      /page[s]?\//i,
      /pageobject[s]?\//i,
      /page-object[s]?\//i,
      /\.page\./i,
      /\.po\./i,
      /pages\//i
    ];
    
    const scanDirectory = async (dirPath, relativePath = '') => {
      const items = await fs.readdir(dirPath);
      
      for (const item of items) {
        const fullPath = path.join(dirPath, item);
        const relativeItemPath = path.join(relativePath, item);
        const stat = await fs.stat(fullPath);
        
        if (stat.isDirectory() && !item.startsWith('.') && item !== 'node_modules') {
          await scanDirectory(fullPath, relativeItemPath);
        } else if (stat.isFile() && (item.endsWith('.js') || item.endsWith('.ts') || item.endsWith('.py'))) {
          // Check if file matches page object patterns
          const isPageObject = commonPageObjectPatterns.some(pattern => 
            pattern.test(relativeItemPath) || pattern.test(item)
          );
          
          if (isPageObject) {
            const content = await fs.readFile(fullPath, 'utf8');
            pageObjectFiles.push({
              path: relativeItemPath,
              fullPath,
              name: item,
              size: stat.size,
              modified: stat.mtime,
              hasClasses: /class\s+\w+/g.test(content),
              hasExports: /export\s+(class|function|const)/g.test(content) || /module\.exports/g.test(content)
            });
          }
        }
      }
    };
    
    await scanDirectory(projectPath);
    return pageObjectFiles;
    
  } catch (error) {
    console.warn('Error scanning for page objects:', error.message);
    return [];
  }
}

// Helper function to create test environment
async function createTestEnvironment(outputDir, framework, language) {
  if (framework === 'playwright') {
    const packageJson = {
      "name": "migrated-playwright-test",
      "version": "1.0.0",
      "description": "Migrated Selenium test for Playwright",
      "scripts": {
        "test": "playwright test",
        "test:headed": "playwright test --headed",
        "test:debug": "playwright test --debug"
      },
      "devDependencies": {
        "@playwright/test": "^1.40.0"
      }
    };
    
    if (language === 'python') {
      packageJson.scripts = {
        "test": "python -m pytest -v",
        "install": "pip install playwright pytest"
      };
      packageJson.devDependencies = {};
      
      // Create requirements.txt for Python
      const requirements = "playwright\npytest\npytest-playwright";
      await fs.writeFile(path.join(outputDir, 'requirements.txt'), requirements);
    }
    
    await fs.writeFile(path.join(outputDir, 'package.json'), JSON.stringify(packageJson, null, 2));
    
    // Create playwright.config.js
    const playwrightConfig = `module.exports = {
  testDir: './',
  timeout: 30000,
  expect: {
    timeout: 5000
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'https://www.selenium.dev/selenium/web/',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...require('@playwright/test').devices['Desktop Chrome'] }
    }
  ]
};`;
    
    await fs.writeFile(path.join(outputDir, 'playwright.config.js'), playwrightConfig);
    
  } else if (framework === 'cypress') {
    const packageJson = {
      "name": "migrated-cypress-test",
      "version": "1.0.0",
      "description": "Migrated Selenium test for Cypress",
      "scripts": {
        "test": "cypress run",
        "test:headed": "cypress open"
      },
      "devDependencies": {
        "cypress": "^13.0.0"
      }
    };
    
    await fs.writeFile(path.join(outputDir, 'package.json'), JSON.stringify(packageJson, null, 2));
    
    // Create cypress.config.js
    const cypressConfig = `const { defineConfig } = require('cypress');

module.exports = defineConfig({
  e2e: {
    baseUrl: 'https://www.selenium.dev/selenium/web/',
    supportFile: false,
    specPattern: '*.cy.js',
    video: false,
    screenshot: false
  }
});`;
    
    await fs.writeFile(path.join(outputDir, 'cypress.config.js'), cypressConfig);
  }
}

// API Routes

// Get supported frameworks and languages
app.get('/api/frameworks', (req, res) => {
  const frameworks = {
    playwright: {
      name: 'Playwright',
      description: 'Modern end-to-end testing framework',
      languages: [
        { code: 'javascript', name: 'JavaScript', extension: '.spec.js' },
        { code: 'typescript', name: 'TypeScript', extension: '.spec.ts' },
        { code: 'python', name: 'Python', extension: '_test.py' }
      ],
      features: ['Cross-browser', 'Auto-wait', 'Network interception', 'Mobile testing']
    },
    cypress: {
      name: 'Cypress',
      description: 'Fast, easy and reliable testing for anything that runs in a browser',
      languages: [
        { code: 'javascript', name: 'JavaScript', extension: '.cy.js' },
        { code: 'typescript', name: 'TypeScript', extension: '.cy.ts' }
      ],
      features: ['Real-time reloads', 'Time travel', 'Network stubbing', 'Visual testing']
    }
  };
  
  res.json(frameworks);
});

// Ollama Configuration Endpoints
app.post('/api/ollama/connect', async (req, res) => {
  try {
    const { url } = req.body;
    const result = await ollamaService.initialize(url || 'http://localhost:11434');
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/ollama/status', (req, res) => {
  const status = ollamaService.getStatus();
  res.json(status);
});

app.get('/api/ollama/models', async (req, res) => {
  try {
    const models = await ollamaService.getAvailableModels();
    res.json({ success: true, models });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message, models: [] });
  }
});

// Test Framework Options
app.get('/api/test-frameworks', (req, res) => {
  const testFrameworks = {
    testng: {
      name: 'TestNG',
      description: 'Testing framework inspired by JUnit and NUnit',
      languages: ['java'],
      features: ['Annotations', 'Parallel execution', 'Data providers', 'Flexible test configuration']
    },
    cucumber: {
      name: 'Cucumber',
      description: 'Behavior-driven development framework',
      languages: ['javascript', 'typescript', 'python', 'java'],
      features: ['Gherkin syntax', 'BDD approach', 'Living documentation', 'Cross-platform']
    },
    jest: {
      name: 'Jest',
      description: 'JavaScript testing framework with built-in assertions',
      languages: ['javascript', 'typescript'],
      features: ['Zero configuration', 'Snapshot testing', 'Mocking', 'Code coverage']
    },
    pytest: {
      name: 'Pytest',
      description: 'Python testing framework',
      languages: ['python'],
      features: ['Simple syntax', 'Fixtures', 'Parametrized testing', 'Plugin ecosystem']
    }
  };
  
  res.json(testFrameworks);
});

// Upload trace file
app.post('/api/upload', upload.single('trace'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }

    const jobId = uuidv4();
    const filePath = req.file.path;
    
    // Analyze the uploaded file
    const fileContent = await fs.readFile(filePath, 'utf8');
    const lines = fileContent.split('\n').filter(line => line.trim());
    
    let totalSteps = 0;
    let supportedSteps = 0;
    const actionTypes = {};
    
    lines.forEach(line => {
      try {
        const event = JSON.parse(line);
        if (event.evt === 'step.ok') {
          totalSteps++;
          
          // Count action types
          if (actionTypes[event.kind]) {
            actionTypes[event.kind]++;
          } else {
            actionTypes[event.kind] = 1;
          }
          
          // Check if action is supported
          const supportedActions = ['get', 'click', 'sendKeys', 'clear', 'getTagName', 'Navigation.refresh', 'Navigation.back', 'Navigation.forward'];
          if (supportedActions.includes(event.kind)) {
            supportedSteps++;
          }
        }
      } catch (e) {
        // Skip invalid JSON lines
      }
    });
    
    const analysis = {
      totalSteps,
      supportedSteps,
      unsupportedSteps: totalSteps - supportedSteps,
      conversionRate: totalSteps > 0 ? Math.round((supportedSteps / totalSteps) * 100) : 0,
      actionTypes,
      fileSize: req.file.size,
      fileName: req.file.originalname
    };
    
    // Store job info
    conversionJobs.set(jobId, {
      id: jobId,
      filePath,
      analysis,
      status: 'analyzed',
      createdAt: new Date(),
      startTime: Date.now()
    });
    
    res.json({
      success: true,
      jobId,
      analysis
    });
    
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ success: false, error: 'Failed to process uploaded file' });
  }
});

// Get job status
app.get('/api/job/:jobId', (req, res) => {
  const job = conversionJobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  res.json(job);
});

// Get conversion status for polling
app.get('/api/status/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = conversionJobs.get(jobId);
  
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  
  // Return status with progress information and detailed logs
  const response = {
    status: job.status,
    progress: job.progress || 0,
    message: job.message || '',
    stats: job.stats || null,
    output: job.output || null,
    pageObjectAnalysis: job.pageObjectAnalysis || null,
    logs: job.logs || [],
    aiInteractions: job.aiInteractions || [],
    startTime: job.startTime,
    currentStep: job.currentStep || 'initializing'
  };
  
  if (job.status === 'failed') {
    response.error = job.error;
  }
  
  res.json(response);
});

// Convert trace to target framework using Ollama
app.post('/api/convert/:jobId', async (req, res) => {
  try {
    const { jobId } = req.params;
    const { framework, language, testFramework, model, outputDirectory } = req.body;
    
    const job = conversionJobs.get(jobId);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    
    // Initialize detailed logging
    job.status = 'converting';
    job.progress = 10;
    job.message = 'Reading trace file...';
    job.framework = framework;
    job.language = language;
    job.testFramework = testFramework;
    job.model = model;
    job.outputDirectory = outputDirectory;
    job.startTime = Date.now();
    job.logs = [];
    job.aiInteractions = [];
    conversionJobs.set(jobId, job);
    
    // Emit initial progress
    emitProgress(jobId, {
      progress: 10,
      message: 'Reading trace file...',
      step: 'initialization',
      timestamp: new Date().toISOString(),
      details: 'Starting conversion process with AI model: ' + model
    });
    
    // Read selenium trace content
    const traceContent = await fs.readFile(job.filePath, 'utf8');
    const traceLines = traceContent.split('\n').filter(line => line.trim()).length;
    
    // Log trace analysis
    const traceLog = {
      timestamp: new Date().toISOString(),
      step: 'trace_analysis',
      message: `Analyzed trace file: ${traceLines} actions found`,
      details: `File size: ${traceContent.length} bytes, Actions: ${traceLines}`
    };
    job.logs.push(traceLog);
    
    // Update progress
    job.progress = 30;
    job.message = 'Generating test code with AI...';
    conversionJobs.set(jobId, job);
    
    emitProgress(jobId, {
      progress: 30,
      message: 'Generating test code with AI...',
      step: 'ai_generation',
      timestamp: new Date().toISOString(),
      details: `Sending ${traceLines} actions to AI model ${model} for conversion to ${framework} (${language})`,
      logs: [traceLog]
    });
    
    // Check if Ollama service is connected
    console.log('Checking Ollama connection status:', ollamaService.isConnected);
    if (!ollamaService.isConnected) {
      console.log('Ollama not connected, attempting to initialize...');
      // Try to initialize connection
      const connectionResult = await ollamaService.initialize();
      console.log('Ollama initialization result:', connectionResult);
      if (!connectionResult.success) {
        throw new Error(`Ollama service not connected: ${connectionResult.message}`);
      }
    }

    // Use Ollama to generate test code with streaming
    console.log(`Starting AI generation with model: ${model}, framework: ${framework}, language: ${language}`);
    const aiStartTime = Date.now();
    let streamingContent = '';
    
    const result = await ollamaService.generateTestCode(
      model,
      traceContent,
      framework,
      language,
      testFramework || 'jest',
      { 
        outputDirectory,
        onStream: (chunk, fullContent) => {
          streamingContent = fullContent;
          console.log(`Streaming chunk received: ${chunk.length} chars, total: ${fullContent.length}`);
          // Emit streaming response to frontend
          emitProgress(jobId, {
            progress: 30 + Math.min(30, Math.floor(fullContent.length / 100)), // Progress 30-60%
            message: 'AI is generating test code...',
            step: 'ai_streaming',
            timestamp: new Date().toISOString(),
            details: `Generated ${fullContent.length} characters so far`,
            streamingResponse: chunk,
            model: model
          });
        }
      }
    );
    const aiEndTime = Date.now();
    console.log(`AI generation completed in ${aiEndTime - aiStartTime}ms, result:`, result ? 'Success' : 'Failed');
    
    // Log AI interaction
    const aiLog = {
      timestamp: new Date().toISOString(),
      step: 'ai_completion',
      message: `AI model ${model} completed code generation`,
      details: `Processing time: ${aiEndTime - aiStartTime}ms, Generated ${result.code.split('\n').length} lines of code`,
      model: model,
      processingTime: aiEndTime - aiStartTime,
      inputSize: traceContent.length,
      outputSize: result.code.length
    };
    job.logs.push(aiLog);
    job.aiInteractions.push({
      model: model,
      prompt: `Convert ${traceLines} Selenium actions to ${framework} ${language}`,
      response: `Generated ${result.code.split('\n').length} lines of test code`,
      processingTime: aiEndTime - aiStartTime,
      timestamp: new Date().toISOString()
    });
    
    // Update progress
    job.progress = 60;
    job.message = 'Setting up output directory...';
    conversionJobs.set(jobId, job);
    
    emitProgress(jobId, {
      progress: 60,
      message: 'Setting up output directory...',
      step: 'file_setup',
      timestamp: new Date().toISOString(),
      details: `Creating output directory and saving generated test file`,
      logs: [aiLog]
    });
    
    // Determine output directory
    const outputDir = outputDirectory || path.join(__dirname, '../outputs', jobId);
    await fs.ensureDir(outputDir);
    
    // Save converted test
    const outputFile = path.join(outputDir, result.filename);
    await fs.writeFile(outputFile, result.code);
    
    const fileLog = {
      timestamp: new Date().toISOString(),
      step: 'file_creation',
      message: `Created test file: ${result.filename}`,
      details: `File path: ${outputFile}, Size: ${result.code.length} bytes`
    };
    job.logs.push(fileLog);
    
    // Update progress
    job.progress = 75;
    job.message = 'Creating test environment...';
    conversionJobs.set(jobId, job);
    
    emitProgress(jobId, {
      progress: 75,
      message: 'Creating test environment...',
      step: 'environment_setup',
      timestamp: new Date().toISOString(),
      details: `Setting up ${framework} test environment with ${language} configuration`,
      logs: [fileLog]
    });
    
    // Create package.json and configuration files for the test to run
    await createTestEnvironment(outputDir, framework, language);
    
    // Analyze page objects if output directory is specified (bonus feature)
    let pageObjectAnalysis = null;
    if (outputDirectory) {
      try {
        job.progress = 85;
        job.message = 'Analyzing page objects...';
        conversionJobs.set(jobId, job);
        
        emitProgress(jobId, {
          progress: 85,
          message: 'Analyzing page objects...',
          step: 'page_object_analysis',
          timestamp: new Date().toISOString(),
          details: `Scanning ${outputDirectory} for existing page objects and analyzing reusability`
        });
        
        // Scan for existing page objects in the output directory
        const existingFiles = await scanProjectForPageObjects(outputDirectory);
        
        const pageObjectStartTime = Date.now();
        pageObjectAnalysis = await ollamaService.analyzePageObjects(
          model,
          outputDirectory,
          result.code,
          existingFiles
        );
        const pageObjectEndTime = Date.now();
        
        const pageObjectLog = {
          timestamp: new Date().toISOString(),
          step: 'page_object_completion',
          message: `Page object analysis completed`,
          details: `Found ${existingFiles.length} existing files, identified ${pageObjectAnalysis?.newPageObjects?.length || 0} new page objects`,
          processingTime: pageObjectEndTime - pageObjectStartTime
        };
        job.logs.push(pageObjectLog);
        job.aiInteractions.push({
          model: model,
          prompt: `Analyze page objects in ${outputDirectory}`,
          response: `Found ${pageObjectAnalysis?.newPageObjects?.length || 0} new page objects, ${pageObjectAnalysis?.reusablePageObjects?.length || 0} reusable`,
          processingTime: pageObjectEndTime - pageObjectStartTime,
          timestamp: new Date().toISOString()
        });
        
      } catch (error) {
        console.warn('Page object analysis failed:', error.message);
        const errorLog = {
          timestamp: new Date().toISOString(),
          step: 'page_object_error',
          message: `Page object analysis failed: ${error.message}`,
          details: 'Continuing without page object analysis'
        };
        job.logs.push(errorLog);
      }
    }
    
    // Update progress
    job.progress = 95;
    job.message = 'Calculating statistics...';
    conversionJobs.set(jobId, job);
    
    emitProgress(jobId, {
      progress: 95,
      message: 'Calculating statistics...',
      step: 'statistics_calculation',
      timestamp: new Date().toISOString(),
      details: 'Analyzing generated code and calculating conversion metrics'
    });
    
    // Calculate enhanced conversion stats
    const codeLines = result.code.split('\n');
    const stats = {
      totalLines: codeLines.length,
      codeLines: codeLines.filter(line => line.trim() && !line.trim().startsWith('//')).length,
      commentLines: codeLines.filter(line => line.trim().startsWith('//')).length,
      framework: framework,
      language: language,
      testFramework: testFramework,
      generatedAt: result.generatedAt || new Date().toISOString(),
      model: model,
      hasPageObjects: pageObjectAnalysis?.newPageObjects?.length > 0,
      pageObjects: pageObjectAnalysis?.newPageObjects?.length || 0,
      reusablePageObjects: pageObjectAnalysis?.reusablePageObjects?.length || 0,
      conversionTime: Date.now() - job.startTime,
      fileSize: Buffer.byteLength(result.code, 'utf8')
    };
    
    const completionLog = {
      timestamp: new Date().toISOString(),
      step: 'conversion_completed',
      message: 'AI conversion completed successfully',
      details: `Generated ${stats.totalLines} lines of ${language} code for ${framework} framework`,
      stats: stats
    };
    job.logs.push(completionLog);
    
    // Update job with results
    job.status = 'completed';
    job.progress = 100;
    job.message = 'Conversion completed successfully!';
    job.stats = stats;
    job.output = {
      filename: result.filename,
      content: result.code,
      path: outputFile,
      stats: stats,
      pageObjectAnalysis: pageObjectAnalysis
    };
    conversionJobs.set(jobId, job);
    
    // Emit final completion progress
    emitProgress(jobId, {
      progress: 100,
      message: 'Conversion completed successfully!',
      step: 'completed',
      timestamp: new Date().toISOString(),
      details: `Successfully converted to ${framework} ${language} test with ${stats.totalLines} lines of code`,
      stats: stats,
      logs: [completionLog],
      aiInteractions: job.aiInteractions,
      totalLogs: job.logs.length
    });
    
    res.json({
      success: true,
      framework: job.framework,
      language: job.language,
      testFramework: job.testFramework,
      model: job.model,
      stats: stats,
      generatedCode: result.code,
      output: job.output,
      pageObjectAnalysis: pageObjectAnalysis
    });
    
  } catch (error) {
    console.error('Conversion error:', error);
    
    // Update job status to failed
    const job = conversionJobs.get(req.params.jobId);
    if (job) {
      job.status = 'failed';
      job.error = error.message;
      job.progress = 0;
      job.message = 'Conversion failed: ' + error.message;
      conversionJobs.set(req.params.jobId, job);
      
      // Emit error progress to frontend
      emitProgress(req.params.jobId, {
        progress: 0,
        message: 'Conversion failed: ' + error.message,
        step: 'error',
        timestamp: new Date().toISOString(),
        details: `Error details: ${error.stack || error.message}`,
        error: true
      });
    }
    
    res.status(500).json({ error: 'Conversion failed: ' + error.message });
  }
});

// Execute generated test
app.post('/api/execute/:jobId', async (req, res) => {
  try {
    const { jobId } = req.params;
    const { headless = true } = req.body;
    const job = conversionJobs.get(jobId);
    
    if (!job || !job.output) {
      return res.status(404).json({ error: 'Job or output not found' });
    }
    
    job.status = 'executing';
    conversionJobs.set(jobId, job);
    
    const outputDir = path.dirname(job.output.path);
    
    // First install dependencies
    let installSuccess = false;
    try {
      if (job.framework === 'playwright') {
        if (job.language === 'python') {
          // Install Python dependencies
          await new Promise((resolve, reject) => {
            const install = spawn('python', ['-m', 'pip', 'install', '-r', 'requirements.txt'], { 
              cwd: outputDir,
              stdio: 'pipe',
              shell: true
            });
            install.on('error', (err) => {
              reject(new Error(`pip install spawn error: ${err.message}`));
            });
            install.on('close', (code) => {
              if (code === 0) resolve();
              else reject(new Error(`pip install failed with code ${code}`));
            });
          });
        } else {
          // Install Node.js dependencies
          await new Promise((resolve, reject) => {
            const install = spawn('npm.cmd', ['install'], { 
              cwd: outputDir,
              stdio: 'pipe',
              shell: true
            });
            install.on('error', (err) => {
              reject(new Error(`npm install spawn error: ${err.message}`));
            });
            install.on('close', (code) => {
              if (code === 0) resolve();
              else reject(new Error(`npm install failed with code ${code}`));
            });
          });
          
          // Install Playwright browsers
          await new Promise((resolve, reject) => {
            const installBrowsers = spawn('npx.cmd', ['playwright', 'install'], { 
              cwd: outputDir,
              stdio: 'pipe',
              shell: true
            });
            installBrowsers.on('error', (err) => {
              reject(new Error(`playwright install spawn error: ${err.message}`));
            });
            installBrowsers.on('close', (code) => {
              if (code === 0) resolve();
              else reject(new Error(`playwright install failed with code ${code}`));
            });
          });
        }
      } else if (job.framework === 'cypress') {
        // Install Node.js dependencies for Cypress
         await new Promise((resolve, reject) => {
           const install = spawn('npm.cmd', ['install'], { 
             cwd: outputDir,
             stdio: 'pipe',
             shell: true
           });
           install.on('error', (err) => {
             reject(new Error(`npm install spawn error: ${err.message}`));
           });
          install.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`npm install failed with code ${code}`));
          });
        });
      }
      installSuccess = true;
    } catch (installError) {
      job.status = 'failed';
      job.error = `Dependency installation failed: ${installError.message}`;
      conversionJobs.set(jobId, job);
      return res.status(500).json({ error: job.error });
    }
    
    // Execute the test based on framework
    let command, args;
    
    if (job.framework === 'playwright') {
      if (job.language === 'python') {
        command = 'python';
        args = ['-m', 'pytest', job.output.filename, '-v'];
        if (!headless) {
          args.push('--headed');
        }
      } else {
        command = 'npx.cmd';
        args = ['playwright', 'test', job.output.filename];
        if (!headless) {
          args.push('--headed');
        }
      }
    } else if (job.framework === 'cypress') {
      command = 'npx.cmd';
      args = ['cypress', 'run', '--spec', job.output.filename];
      if (!headless) {
        args.push('--headed');
      }
    }
    
    const execution = spawn(command, args, { 
      cwd: outputDir,
      stdio: 'pipe',
      shell: true
    });
    
    execution.on('error', (err) => {
      job.status = 'execution_failed';
      job.execution = {
        success: false,
        exitCode: -1,
        output: '',
        error: `Test execution spawn error: ${err.message}`
      };
      conversionJobs.set(jobId, job);
    });
    
    let output = '';
    let error = '';
    
    execution.stdout.on('data', (data) => {
      output += data.toString();
    });
    
    execution.stderr.on('data', (data) => {
      error += data.toString();
    });
    
    execution.on('close', (code) => {
      job.status = 'execution_completed';
      job.execution = {
        exitCode: code,
        output,
        error,
        success: code === 0
      };
      conversionJobs.set(jobId, job);
    });
    
    // Return immediately with execution started status
    res.json({
      success: true,
      message: 'Test execution started',
      executionId: jobId
    });
    
  } catch (error) {
    console.error('Execution error:', error);
    res.status(500).json({ error: 'Failed to execute test: ' + error.message });
  }
});

// Download generated test
app.get('/api/download/:jobId', async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = conversionJobs.get(jobId);
    
    if (!job || !job.output) {
      return res.status(404).json({ error: 'Job or output not found' });
    }
    
    const outputDir = path.dirname(job.output.path);
    const archiver = require('archiver');
    
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="test-${job.framework}-${jobId}.zip"`);
    
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(res);
    
    // Add all files from the output directory
    archive.directory(outputDir, false);
    
    await archive.finalize();
    
  } catch (error) {
    console.error('Download error:', error);
    res.status(500).json({ error: 'Failed to create download: ' + error.message });
  }
});

// Get execution status
app.get('/api/execution-status/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = conversionJobs.get(jobId);
  
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  
  if (job.status === 'execution_completed' || job.status === 'execution_failed') {
    res.json({
      status: job.status === 'execution_completed' ? 'completed' : 'failed',
      output: job.execution ? (job.execution.output + '\n' + job.execution.error) : 'No output available',
      exitCode: job.execution ? job.execution.exitCode : -1,
      success: job.execution ? job.execution.success : false
    });
  } else if (job.status === 'executing') {
    res.json({
      status: 'running',
      message: 'Test execution in progress...'
    });
  } else {
    res.json({
      status: 'pending',
      message: 'Test not yet executed'
    });
  }
});

// Validate and create output directory
app.post('/api/validate-directory', async (req, res) => {
  try {
    const { directory } = req.body;
    
    if (!directory) {
      return res.status(400).json({ error: 'Directory path is required' });
    }
    
    // Check if directory exists or can be created
    try {
      await fs.ensureDir(directory);
      const stats = await fs.stat(directory);
      
      if (!stats.isDirectory()) {
        return res.status(400).json({ error: 'Path exists but is not a directory' });
      }
      
      // Check if directory is writable
      const testFile = path.join(directory, '.write-test');
      await fs.writeFile(testFile, 'test');
      await fs.remove(testFile);
      
      res.json({ 
        success: true, 
        message: 'Directory is valid and writable',
        path: path.resolve(directory)
      });
      
    } catch (error) {
      res.status(400).json({ 
        error: `Cannot access directory: ${error.message}` 
      });
    }
    
  } catch (error) {
    console.error('Directory validation error:', error);
    res.status(500).json({ error: 'Failed to validate directory' });
  }
});

// Get suggested output directories
app.get('/api/suggested-directories', (req, res) => {
  try {
    const suggestions = [
      {
        path: path.join(process.cwd(), 'outputs'),
        name: 'Default Output Directory',
        description: 'Project default output folder'
      },
      {
        path: path.join(require('os').homedir(), 'Documents', 'test-migrations'),
        name: 'Documents Folder',
        description: 'User documents directory'
      },
      {
        path: path.join(require('os').homedir(), 'Desktop', 'migrated-tests'),
        name: 'Desktop Folder',
        description: 'Desktop directory for easy access'
      }
    ];
    
    res.json({ suggestions });
  } catch (error) {
    console.error('Error getting suggested directories:', error);
    res.status(500).json({ error: 'Failed to get directory suggestions' });
  }
});

// Analyze page objects in existing project
app.post('/api/analyze-page-objects', async (req, res) => {
  try {
    const { model, projectPath, testCode } = req.body;
    
    if (!model || !projectPath || !testCode) {
      return res.status(400).json({ error: 'Missing required parameters: model, projectPath, testCode' });
    }
    
    // Check if project directory exists
    if (!await fs.pathExists(projectPath)) {
      return res.status(400).json({ error: 'Project directory does not exist' });
    }
    
    // Scan project directory for existing page objects
    const existingFiles = await scanProjectForPageObjects(projectPath);
    
    // Use Ollama to analyze page objects with existing files context
    const analysis = await ollamaService.analyzePageObjects(model, projectPath, testCode, existingFiles);
    
    // Enhance analysis with file system information
    const enhancedAnalysis = {
      ...analysis,
      existingFiles,
      projectPath,
      analyzedAt: new Date().toISOString()
    };
    
    res.json({ success: true, analysis: enhancedAnalysis });
    
  } catch (error) {
    console.error('Page object analysis error:', error);
    res.status(500).json({ error: 'Failed to analyze page objects: ' + error.message });
  }
});

// Get all jobs (for dashboard)
app.get('/api/jobs', (req, res) => {
  const jobs = Array.from(conversionJobs.values())
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(jobs);
});

// Server logs endpoint
app.get('/api/logs', (req, res) => {
  try {
    // In a real application, you might read from actual log files
    // For now, we'll return recent console output or job-related logs
    const recentJobs = Array.from(conversionJobs.values())
      .slice(-5) // Get last 5 jobs
      .map(job => {
        let logEntry = `[${new Date().toISOString()}] Job ${job.id}: ${job.status}`;
        if (job.framework) logEntry += ` (${job.framework})`;
        if (job.error) logEntry += ` - Error: ${job.error}`;
        if (job.execution) {
          logEntry += `\n  Execution: ${job.execution.success ? 'SUCCESS' : 'FAILED'} (exit code: ${job.execution.exitCode})`;
        }
        return logEntry;
      })
      .join('\n\n');
    
    const serverInfo = `Framework Migration Server - Port ${PORT}\nUpload Directory: ${path.join(__dirname, '../uploads')}\nOutput Directory: ${path.join(__dirname, '../outputs')}\n\nRecent Activity:\n${recentJobs || 'No recent activity'}`;
    
    res.json({ content: serverInfo });
  } catch (error) {
    console.error('Error fetching logs:', error);
    res.status(500).json({ error: 'Failed to fetch server logs' });
  }
});

// Serve React app
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Error handling middleware
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ success: false, error: 'File upload error: ' + error.message });
  }
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  
  socket.on('join-job', (jobId) => {
    socket.join(jobId);
    console.log(`Client ${socket.id} joined job ${jobId}`);
  });
  
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// Helper function to emit progress updates
function emitProgress(jobId, data) {
  io.to(jobId).emit('progress-update', data);
}

server.listen(PORT, async () => {
  console.log(`🚀 Framework Migration Server running on port ${PORT}`);
  console.log(`📁 Upload directory: ${path.join(__dirname, '../uploads')}`);
  console.log(`📤 Output directory: ${path.join(__dirname, '../outputs')}`);
  console.log(`🔌 WebSocket server ready for real-time updates`);
  
  // Initialize Ollama service at startup
  console.log('🤖 Initializing Ollama service...');
  try {
    const result = await ollamaService.initialize();
    if (result.success) {
      console.log('✅ Ollama service connected successfully');
    } else {
      console.log('⚠️  Ollama service connection failed:', result.message);
      console.log('   You can still use the app, but AI features will require manual connection');
    }
  } catch (error) {
    console.log('⚠️  Ollama service initialization error:', error.message);
    console.log('   You can still use the app, but AI features will require manual connection');
  }
});