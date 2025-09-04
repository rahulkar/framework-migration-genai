const axios = require('axios');
const { Ollama } = require('ollama');

class OllamaService {
  constructor() {
    this.baseUrl = 'http://localhost:11434';
    this.ollama = null;
    this.isConnected = false;
  }

  /**
   * Initialize connection to Ollama with custom URL
   * @param {string} url - Ollama server URL
   */
  async initialize(url = 'http://localhost:11434') {
    try {
      this.baseUrl = url;
      this.ollama = new Ollama({ host: url });
      
      // Test connection
      await this.testConnection();
      this.isConnected = true;
      return { success: true, message: 'Connected to Ollama successfully' };
    } catch (error) {
      this.isConnected = false;
      return { success: false, message: `Failed to connect to Ollama: ${error.message}` };
    }
  }

  /**
   * Test connection to Ollama server
   */
  async testConnection() {
    try {
      const response = await axios.get(`${this.baseUrl}/api/tags`, { 
        timeout: 10000,
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        }
      });
      
      // Check if response is valid JSON
      if (typeof response.data === 'string') {
        throw new Error('Server returned non-JSON response. Make sure Ollama is running properly.');
      }
      
      return response.status === 200;
    } catch (error) {
      if (error.code === 'ECONNREFUSED') {
        throw new Error(`Cannot connect to Ollama server at ${this.baseUrl}. Make sure Ollama is running.`);
      }
      if (error.code === 'ETIMEDOUT') {
        throw new Error(`Connection timeout to Ollama server at ${this.baseUrl}. Check if the server is responsive.`);
      }
      if (error.response && error.response.status === 404) {
        throw new Error(`Ollama API not found at ${this.baseUrl}. Check if Ollama is properly installed.`);
      }
      if (error.message.includes('JSON.parse')) {
        throw new Error('Invalid response from Ollama server. The server may be returning an error page.');
      }
      throw new Error(`Cannot connect to Ollama at ${this.baseUrl}: ${error.message}`);
    }
  }

  /**
   * Get list of available models
   */
  async getAvailableModels() {
    try {
      if (!this.isConnected) {
        throw new Error('Not connected to Ollama. Please initialize first.');
      }

      const response = await axios.get(`${this.baseUrl}/api/tags`, { 
        timeout: 10000,
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        }
      });
      
      // Check if response is valid JSON
      if (typeof response.data === 'string') {
        throw new Error('Server returned non-JSON response. Make sure Ollama is running properly.');
      }
      
      const models = response.data.models || [];
      
      return models.map(model => ({
        name: model.name,
        size: model.size,
        modified_at: model.modified_at,
        digest: model.digest,
        details: model.details
      }));
    } catch (error) {
      if (error.code === 'ECONNREFUSED') {
        throw new Error('Cannot connect to Ollama server. Make sure Ollama is running on ' + this.baseUrl);
      }
      if (error.response && error.response.status === 404) {
        throw new Error('Ollama API endpoint not found. Check if Ollama is properly installed and running.');
      }
      if (error.message.includes('JSON.parse')) {
        throw new Error('Invalid JSON response from Ollama server. The server may be returning an error page.');
      }
      throw new Error(`Failed to fetch models: ${error.message}`);
    }
  }

  /**
   * Generate test code using Ollama
   * @param {string} modelName - Name of the model to use
   * @param {string} seleniumTrace - Selenium trace data
   * @param {string} targetFramework - Target framework (playwright/cypress)
   * @param {string} targetLanguage - Target language (javascript/typescript/python)
   * @param {string} testFramework - Test framework (testng/cucumber)
   * @param {Object} options - Additional options
   */
  async generateTestCode(modelName, seleniumTrace, targetFramework, targetLanguage, testFramework, options = {}) {
    try {
      if (!this.isConnected) {
        throw new Error('Not connected to Ollama. Please initialize first.');
      }

      const prompt = this.buildConversionPrompt(
        seleniumTrace, 
        targetFramework, 
        targetLanguage, 
        testFramework, 
        options
      );

      const response = await this.ollama.generate({
        model: modelName,
        prompt: prompt,
        stream: true,
        options: {
          temperature: 0.1, // Low temperature for consistent code generation
          top_p: 0.9,
          num_predict: 4000 // Allow longer responses for complete test files
        }
      });

      let fullResponse = '';
      for await (const part of response) {
        if (part.response) {
          fullResponse += part.response;
          // Emit streaming update if callback provided
          if (options.onStream) {
            options.onStream(part.response, fullResponse);
          }
        }
      }

      return this.parseGeneratedCode(fullResponse, targetFramework, targetLanguage);
    } catch (error) {
      throw new Error(`Failed to generate test code: ${error.message}`);
    }
  }

  /**
   * Analyze existing page objects in target directory
   * @param {string} modelName - Name of the model to use
   * @param {string} targetDirectory - Directory to analyze
   * @param {string} newTestCode - New test code to analyze
   * @param {Array} existingFiles - Optional array of existing page object files
   */
  async analyzePageObjects(modelName, targetDirectory, newTestCode, existingFiles = []) {
    try {
      if (!this.isConnected) {
        throw new Error('Not connected to Ollama. Please initialize first.');
      }

      const prompt = this.buildPageObjectAnalysisPrompt(targetDirectory, newTestCode, existingFiles);

      const response = await this.ollama.generate({
        model: modelName,
        prompt: prompt,
        stream: false,
        options: {
          temperature: 0.2,
          top_p: 0.8,
          num_predict: 3000 // Allow longer responses for detailed analysis
        }
      });

      return this.parsePageObjectAnalysis(response.response);
    } catch (error) {
      throw new Error(`Failed to analyze page objects: ${error.message}`);
    }
  }

  /**
   * Build conversion prompt for Ollama
   */
  buildConversionPrompt(seleniumTrace, targetFramework, targetLanguage, testFramework, options) {
    const frameworkInstructions = {
      playwright: {
        javascript: 'Use Playwright with JavaScript. Import { test, expect } from @playwright/test.',
        typescript: 'Use Playwright with TypeScript. Import { test, expect } from @playwright/test.',
        python: 'Use Playwright with Python. Import pytest and playwright.sync_api.'
      },
      cypress: {
        javascript: 'Use Cypress with JavaScript. Use cy.visit(), cy.get(), cy.click(), etc.',
        typescript: 'Use Cypress with TypeScript. Use cy.visit(), cy.get(), cy.click(), etc.'
      }
    };

    const testFrameworkInstructions = {
      testng: 'Structure the test using TestNG annotations (@Test, @BeforeMethod, @AfterMethod)',
      cucumber: 'Create Cucumber step definitions with Given, When, Then steps'
    };

    return `You are an expert test automation engineer. Convert the following Selenium trace to ${targetFramework} test code in ${targetLanguage}.

${frameworkInstructions[targetFramework][targetLanguage]}
${testFrameworkInstructions[testFramework] || ''}

Selenium Trace Data:
${seleniumTrace}

Requirements:
1. Generate clean, maintainable test code
2. Use modern best practices for ${targetFramework}
3. Include proper waits and assertions
4. Add meaningful test descriptions
5. Handle page objects if applicable
6. Include error handling
7. Use ${testFramework} structure if specified

Generate only the test code without explanations. Start with imports and end with complete test methods.`;
  }

  /**
   * Build page object analysis prompt
   */
  buildPageObjectAnalysisPrompt(targetDirectory, newTestCode, existingFiles = []) {
    const existingFilesInfo = existingFiles.length > 0 
      ? `\n\nExisting Page Object Files Found:\n${existingFiles.map(f => `- ${f.path} (${f.hasClasses ? 'has classes' : 'no classes'}, ${f.hasExports ? 'has exports' : 'no exports'})`).join('\n')}`
      : '\n\nNo existing page object files found in the project.';
    
    return `You are an expert test automation architect. Analyze the following test code and project structure to identify page object patterns and reuse opportunities.

New Test Code:
${newTestCode}

Target Directory: ${targetDirectory}${existingFilesInfo}

Analysis Tasks:
1. **Element Extraction**: Identify UI elements (selectors, locators) that should be centralized in page objects
2. **Action Grouping**: Find related actions that belong to the same page or component
3. **Reuse Opportunities**: Suggest how existing page objects could be extended or reused
4. **New Page Objects**: Recommend new page object classes to create
5. **Code Refactoring**: Provide refactored code that follows page object model best practices
6. **Maintenance Benefits**: Explain how the suggested changes improve maintainability

Respond in JSON format with:
{
  "existingPageObjects": [
    {
      "name": "string",
      "path": "string", 
      "canReuse": "boolean",
      "suggestedExtensions": ["string"]
    }
  ],
  "newPageObjects": [
    {
      "name": "string",
      "purpose": "string",
      "elements": ["string"],
      "methods": ["string"],
      "priority": "high|medium|low"
    }
  ],
  "refactoredCode": "string",
  "recommendations": [
    {
      "type": "reuse|create|refactor|optimize",
      "description": "string",
      "benefit": "string",
      "effort": "low|medium|high"
    }
  ],
  "summary": {
    "totalElements": "number",
    "reusableElements": "number", 
    "newPageObjectsNeeded": "number",
    "maintenanceImprovement": "string"
  }
}`;
  }

  /**
   * Parse generated code response
   */
  parseGeneratedCode(response, targetFramework, targetLanguage) {
    // Extract code blocks from response
    const codeBlockRegex = /```(?:javascript|typescript|python)?\n([\s\S]*?)```/g;
    const matches = [...response.matchAll(codeBlockRegex)];
    
    let code = '';
    if (matches.length > 0) {
      code = matches[0][1].trim();
    } else {
      // If no code blocks found, use the entire response
      code = response.trim();
    }

    // Generate filename based on framework and language
    const extensions = {
      javascript: '.js',
      typescript: '.ts',
      python: '.py'
    };

    const filename = `migrated-test${extensions[targetLanguage] || '.js'}`;

    return {
      code,
      filename,
      framework: targetFramework,
      language: targetLanguage,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Parse page object analysis response
   */
  parsePageObjectAnalysis(response) {
    try {
      // Try to extract JSON from response
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
      
      // Fallback if JSON parsing fails
      return {
        existingPageObjects: [],
        newPageObjects: [],
        refactoredCode: response,
        recommendations: ['Manual review recommended']
      };
    } catch (error) {
      return {
        existingPageObjects: [],
        newPageObjects: [],
        refactoredCode: response,
        recommendations: ['Failed to parse analysis results']
      };
    }
  }

  /**
   * Get connection status
   */
  getStatus() {
    return {
      connected: this.isConnected,
      baseUrl: this.baseUrl
    };
  }
}

module.exports = OllamaService;