class FrameworkMigrationApp {
    constructor() {
        this.currentStep = 1;
        this.jobId = null;
        this.selectedFramework = null;
        this.selectedLanguage = null;
        this.selectedTestFramework = null;
        this.selectedModel = null;
        this.ollamaUrl = 'http://localhost:11434';
        this.outputDirectory = null;
        this.frameworks = {};
        this.testFrameworks = {};
        this.availableModels = [];
        this.socket = null;
        this.conversionLogs = [];
        this.aiInteractions = [];
        this.conversionStartTime = null;
        this.currentWorkflowStep = null;
        this.llmCallCount = 0;
        this.generatedLinesCount = 0;
        this.streamingBuffer = '';
        this.isStreamingActive = false;
        
        this.init();
    }
    
    init() {
        // Initialize connection status as disconnected
        this.updateConnectionStatus(false, null);
        this.initializeSocket();
        this.setupEventListeners();
        this.loadFrameworks();
        this.loadTestFrameworks();
    }
    
    initializeSocket() {
        this.socket = io();
        
        this.socket.on('connect', () => {
            console.log('Connected to server via WebSocket');
            this.updateConnectionStatus(true, this.selectedModel);
        });
        
        this.socket.on('progress-update', (data) => {
            this.handleRealTimeProgress(data);
        });
        
        this.socket.on('disconnect', () => {
            console.log('Disconnected from server');
            this.updateConnectionStatus(false, this.selectedModel);
        });
    }
    
    handleRealTimeProgress(data) {
        // Initialize conversion start time
        if (!this.conversionStartTime && data.step !== 'initializing') {
            this.conversionStartTime = Date.now();
            this.startElapsedTimeUpdater();
        }
        
        // Update progress bar and statistics
        this.updateProgress(data.progress, data.message);
        this.updateLiveStatistics(data);
        
        // Update workflow visualization
        this.updateWorkflowStep(data.step, data.progress);
        
        // Update connection status
        this.updateConnectionStatus(true, data.model);
        
        // Update current status
        this.updateCurrentStatus(data.message, data.step);
        
        // Handle AI interactions
        if (data.aiInteractions && data.aiInteractions.length > 0) {
            data.aiInteractions.forEach(interaction => {
                this.addLLMInteraction(interaction);
                this.llmCallCount++;
            });
        }
        
        // Handle streaming responses
        if (data.streaming || data.step === 'ai_streaming') {
            // Only start streaming once per conversion
            if (!this.isStreamingActive && (data.streamingStart || data.step === 'ai_streaming')) {
                // Start streaming for a new LLM interaction
                this.startStreamingResponse(data.model);
                this.isStreamingActive = true;
            }
            if (data.streamingResponse) {
                // Update streaming text
                this.updateStreamingResponse(data.streamingResponse, data.isComplete, data.model);
            } else if (data.streamingText) {
                // Fallback for old property name
                this.updateStreamingResponse(data.streamingText, data.isComplete, data.model);
            } else if (data.isComplete) {
                // Complete streaming
                this.updateStreamingResponse('', true, data.model);
                this.isStreamingActive = false;
            }
        }
        
        // Update generated lines count
        if (data.generatedLines) {
            this.generatedLinesCount = data.generatedLines;
        }
        
        // Add to conversion logs
        if (data.logs && data.logs.length > 0) {
            this.conversionLogs.push(...data.logs);
        }
        
        // Show results when conversion is complete
        if (data.step === 'completed' && data.result) {
            this.displayConversionResults(data.result);
        }
    }
    
    setupEventListeners() {
        // File upload
        const fileInput = document.getElementById('fileInput');
        fileInput.addEventListener('change', (e) => this.handleFileUpload(e));
        
        // Drag and drop
        const dropZone = fileInput.parentElement;
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('border-blue-400');
        });
        
        dropZone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            dropZone.classList.remove('border-blue-400');
        });
        
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('border-blue-400');
            const files = e.dataTransfer.files;
            if (files.length > 0) {
                this.uploadFile(files[0]);
            }
        });
        
        // Navigation buttons
        const proceedToConvertBtn = document.getElementById('proceedToConvert');
        if (proceedToConvertBtn) {
            proceedToConvertBtn.addEventListener('click', () => {
                this.showStep(3);
            });
        }
        
        // Ollama configuration
        const testConnectionBtn = document.getElementById('testConnection');
        if (testConnectionBtn) {
            testConnectionBtn.addEventListener('click', () => {
                this.testOllamaConnection();
            });
        }
        
        const proceedToConversionBtn = document.getElementById('proceedToConversion');
        if (proceedToConversionBtn) {
            proceedToConversionBtn.addEventListener('click', () => {
                console.log('Proceed to Conversion button clicked!');
                console.log('Button disabled state:', proceedToConversionBtn.disabled);
                console.log('Button classes:', proceedToConversionBtn.className);
                this.showStep(4);
                this.startConversion();
            });
        } else {
            console.error('proceedToConversion button not found!');
        }
        
        // Execution buttons
        const downloadTestBtn = document.getElementById('downloadTest');
        if (downloadTestBtn) {
            downloadTestBtn.addEventListener('click', () => {
                this.downloadTest();
            });
        }
        
        const proceedToExecutionBtn = document.getElementById('proceedToExecution');
        if (proceedToExecutionBtn) {
            proceedToExecutionBtn.addEventListener('click', () => {
                this.showStep(5);
            });
        }
        
        const executeTestBtn = document.getElementById('executeTest');
        if (executeTestBtn) {
            executeTestBtn.addEventListener('click', () => {
                this.executeTest();
            });
        }
        
        const startNewBtn = document.getElementById('startNew');
        if (startNewBtn) {
            startNewBtn.addEventListener('click', () => {
                this.resetApp();
            });
        }
        
        // Output directory selection
        const browseDirectoryBtn = document.getElementById('browseDirectory');
        if (browseDirectoryBtn) {
            browseDirectoryBtn.addEventListener('click', () => {
                this.browseOutputDirectory();
            });
        }
        
        // URL input change
        const ollamaUrlInput = document.getElementById('ollamaUrl');
        if (ollamaUrlInput) {
            ollamaUrlInput.addEventListener('input', (e) => {
                this.ollamaUrl = e.target.value;
            });
        }
        
        const outputDirectoryInput = document.getElementById('outputDirectory');
        if (outputDirectoryInput) {
            outputDirectoryInput.addEventListener('input', (e) => {
                this.outputDirectory = e.target.value;
                this.updateDirectoryStatus();
            });
            
            outputDirectoryInput.addEventListener('blur', (e) => {
                if (e.target.value.trim()) {
                    this.validateDirectoryInput(e.target.value.trim());
                }
            });
        }
        
        // Toggle logs button (if exists)
        const toggleLogsBtn = document.getElementById('toggleLogs');
        if (toggleLogsBtn) {
            toggleLogsBtn.addEventListener('click', () => {
                this.toggleConversionLogs();
            });
        }
    }
    
    async loadFrameworks() {
        try {
            const response = await fetch('/api/frameworks');
            this.frameworks = await response.json();
            this.renderFrameworkOptions();
        } catch (error) {
            console.error('Error loading frameworks:', error);
            this.showError('Failed to load framework options');
        }
    }
    
    async loadTestFrameworks() {
        try {
            const response = await fetch('/api/test-frameworks');
            this.testFrameworks = await response.json();
            this.renderTestFrameworkOptions();
        } catch (error) {
            console.error('Error loading test frameworks:', error);
            this.showError('Failed to load test framework options');
        }
    }
    
    async testOllamaConnection() {
        const statusDiv = document.getElementById('connectionStatus');
        const testButton = document.getElementById('testConnection');
        
        testButton.disabled = true;
        testButton.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Testing...';
        
        try {
            await this.withRetry(async () => {
                const response = await fetch('/api/ollama/connect', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ url: this.ollamaUrl })
                });
                
                const result = await response.json();
                
                if (!result.success) {
                    throw new Error(result.message || result.error || 'Connection test failed');
                }
                
                statusDiv.innerHTML = '<i class="fas fa-check-circle text-green-500 mr-1"></i>Connection successful!';
                statusDiv.className = 'text-sm text-green-600';
                
                // Load available models
                await this.loadAvailableModels();
                
                // Show model selection
                document.getElementById('modelSelection').classList.remove('hidden');
                document.getElementById('frameworkLanguageSelection').classList.remove('hidden');
                document.getElementById('testFrameworkSelection').classList.remove('hidden');
                document.getElementById('outputDirectorySelection').classList.remove('hidden');
            }, 3, 2000);
        } catch (error) {
            statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle text-red-500 mr-1"></i>Connection failed: ${error.message}`;
            statusDiv.className = 'text-sm text-red-600';
            this.handleConnectionError(error, () => this.testOllamaConnection());
        } finally {
            testButton.disabled = false;
            testButton.innerHTML = '<i class="fas fa-plug mr-2"></i>Test Connection';
        }
    }
    
    async loadAvailableModels() {
        try {
            await this.withRetry(async () => {
                const response = await fetch('/api/ollama/models', {
                    method: 'GET',
                    headers: {
                        'Content-Type': 'application/json'
                    }
                });
                
                const result = await response.json();
                
                if (!result.success) {
                    throw new Error(result.message || result.error || 'Failed to load models');
                }
                
                this.availableModels = result.models;
                this.renderModelOptions();
            }, 3, 1500);
        } catch (error) {
            this.showError('Failed to load models: ' + error.message, {
                showRetry: true,
                retryCallback: () => this.loadAvailableModels()
            });
        }
    }
    
    renderModelOptions() {
        const container = document.getElementById('modelOptions');
        container.innerHTML = '';
        
        this.availableModels.forEach(model => {
            const option = document.createElement('div');
            option.className = 'model-option bg-gray-50 border-2 border-gray-200 rounded-lg p-4 cursor-pointer hover:border-blue-400 transition-colors';
            option.dataset.model = model.name;
            
            option.innerHTML = `
                <div class="flex items-center justify-between">
                    <div>
                        <h4 class="font-semibold text-gray-800">${model.name}</h4>
                        <p class="text-sm text-gray-600">${this.formatBytes(model.size)}</p>
                    </div>
                    <div class="text-xs text-gray-500">
                        ${new Date(model.modified_at).toLocaleDateString()}
                    </div>
                </div>
            `;
            
            option.addEventListener('click', () => this.selectModel(model.name));
            container.appendChild(option);
        });
    }
    
    selectModel(modelName) {
        // Remove previous selection
        document.querySelectorAll('.model-option').forEach(option => {
            option.classList.remove('border-blue-500', 'bg-blue-50');
            option.classList.add('border-gray-200', 'bg-gray-50');
        });
        
        // Add selection to clicked option
        const selectedOption = document.querySelector(`[data-model="${modelName}"]`);
        selectedOption.classList.remove('border-gray-200', 'bg-gray-50');
        selectedOption.classList.add('border-blue-500', 'bg-blue-50');
        
        this.selectedModel = modelName;
        this.checkConfigurationComplete();
    }
    
    renderFrameworkOptions() {
        const container = document.getElementById('frameworkOptions');
        container.innerHTML = '';
        
        const frameworkIcons = {
            'playwright': 'fas fa-theater-masks',
            'cypress': 'fas fa-tree'
        };
        
        Object.entries(this.frameworks).forEach(([framework, config]) => {
            const option = document.createElement('div');
            option.className = 'framework-option bg-gray-50 border-2 border-gray-200 rounded-lg p-4 cursor-pointer hover:border-blue-400 transition-colors';
            option.dataset.framework = framework;
            
            option.innerHTML = `
                <div class="flex items-center">
                    <i class="${frameworkIcons[framework] || 'fas fa-cogs'} text-2xl text-gray-600 mr-3"></i>
                    <div>
                        <h4 class="font-semibold text-gray-800">${config.name}</h4>
                        <p class="text-sm text-gray-600">${config.description}</p>
                    </div>
                </div>
            `;
            
            option.addEventListener('click', () => this.selectFramework(framework));
            container.appendChild(option);
        });
    }
    
    selectFramework(framework) {
        // Remove previous selection
        document.querySelectorAll('.framework-option').forEach(option => {
            option.classList.remove('border-blue-500', 'bg-blue-50');
            option.classList.add('border-gray-200', 'bg-gray-50');
        });
        
        // Add selection to clicked option
        const selectedOption = document.querySelector(`[data-framework="${framework}"]`);
        selectedOption.classList.remove('border-gray-200', 'bg-gray-50');
        selectedOption.classList.add('border-blue-500', 'bg-blue-50');
        
        this.selectedFramework = framework;
        this.renderLanguageOptions();
        this.checkConfigurationComplete();
    }
    
    renderLanguageOptions() {
        const container = document.getElementById('languageOptions');
        container.innerHTML = '';
        
        if (!this.selectedFramework || !this.frameworks[this.selectedFramework]) {
            return;
        }
        
        const languages = this.frameworks[this.selectedFramework].languages;
        
        languages.forEach(language => {
            const option = document.createElement('div');
            option.className = 'language-option bg-gray-50 border-2 border-gray-200 rounded-lg p-3 cursor-pointer hover:border-blue-400 transition-colors';
            option.dataset.language = language.code;
            
            option.innerHTML = `
                <div class="text-center">
                    <div class="font-semibold text-gray-800">${language.name}</div>
                </div>
            `;
            
            option.addEventListener('click', () => this.selectLanguage(language.code));
            container.appendChild(option);
        });
    }
    
    selectLanguage(language) {
        // Remove previous selection
        document.querySelectorAll('.language-option').forEach(option => {
            option.classList.remove('border-blue-500', 'bg-blue-50');
            option.classList.add('border-gray-200', 'bg-gray-50');
        });
        
        // Add selection to clicked option
        const selectedOption = document.querySelector(`[data-language="${language}"]`);
        selectedOption.classList.remove('border-gray-200', 'bg-gray-50');
        selectedOption.classList.add('border-blue-500', 'bg-blue-50');
        
        this.selectedLanguage = language;
        this.checkConfigurationComplete();
    }
    
    renderTestFrameworkOptions() {
        const container = document.getElementById('testFrameworkOptions');
        container.innerHTML = '';
        
        Object.entries(this.testFrameworks).forEach(([framework, config]) => {
            const option = document.createElement('div');
            option.className = 'test-framework-option bg-gray-50 border-2 border-gray-200 rounded-lg p-4 cursor-pointer hover:border-blue-400 transition-colors';
            option.dataset.testFramework = framework;
            
            option.innerHTML = `
                <div class="text-center">
                    <h4 class="font-semibold text-gray-800 mb-2">${config.name}</h4>
                    <p class="text-sm text-gray-600">${config.description}</p>
                </div>
            `;
            
            option.addEventListener('click', () => this.selectTestFramework(framework));
            container.appendChild(option);
        });
    }
    
    selectTestFramework(testFramework) {
        // Remove previous selection
        document.querySelectorAll('.test-framework-option').forEach(option => {
            option.classList.remove('border-blue-500', 'bg-blue-50');
            option.classList.add('border-gray-200', 'bg-gray-50');
        });
        
        // Add selection to clicked option
        const selectedOption = document.querySelector(`[data-test-framework="${testFramework}"]`);
        selectedOption.classList.remove('border-gray-200', 'bg-gray-50');
        selectedOption.classList.add('border-blue-500', 'bg-blue-50');
        
        this.selectedTestFramework = testFramework;
        this.checkConfigurationComplete();
    }
    
    checkConfigurationComplete() {
        const proceedButton = document.getElementById('proceedToConversion');
        const isComplete = this.jobId && this.selectedModel && this.selectedFramework && 
                          this.selectedLanguage && this.selectedTestFramework;
        
        proceedButton.disabled = !isComplete;
    }
    
    async browseOutputDirectory() {
        try {
            // Show directory suggestions modal
            await this.showDirectorySuggestions();
        } catch (error) {
            console.error('Error browsing directories:', error);
            this.showError('Failed to load directory suggestions');
        }
    }
    
    async showDirectorySuggestions() {
        try {
            const response = await fetch('/api/suggested-directories');
            const data = await response.json();
            
            if (!response.ok) {
                throw new Error(data.error || 'Failed to get directory suggestions');
            }
            
            // Create modal for directory selection
            const modal = document.createElement('div');
            modal.className = 'fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50';
            modal.innerHTML = `
                <div class="bg-white rounded-lg p-6 max-w-md w-full mx-4">
                    <h3 class="text-lg font-semibold mb-4">Select Output Directory</h3>
                    <div class="space-y-3 mb-4">
                        ${data.suggestions.map(suggestion => `
                            <div class="border rounded-lg p-3 cursor-pointer hover:bg-gray-50 suggestion-item" 
                                 data-path="${suggestion.path}">
                                <div class="font-medium text-sm">${suggestion.name}</div>
                                <div class="text-xs text-gray-600 mb-1">${suggestion.description}</div>
                                <div class="text-xs text-gray-500 font-mono">${suggestion.path}</div>
                            </div>
                        `).join('')}
                    </div>
                    <div class="mb-4">
                        <label class="block text-sm font-medium text-gray-700 mb-2">Or enter custom path:</label>
                        <input type="text" id="customDirectoryPath" 
                               class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                               placeholder="Enter directory path...">
                    </div>
                    <div class="flex justify-end space-x-3">
                        <button id="cancelDirectorySelection" class="px-4 py-2 text-gray-600 hover:text-gray-800">Cancel</button>
                        <button id="validateDirectory" class="noir-button-primary text-white px-4 py-2 rounded-lg">Validate & Use</button>
                    </div>
                </div>
            `;
            
            document.body.appendChild(modal);
            
            // Add event listeners
            modal.querySelectorAll('.suggestion-item').forEach(item => {
                item.addEventListener('click', () => {
                    const path = item.dataset.path;
                    document.getElementById('customDirectoryPath').value = path;
                    // Highlight selected suggestion
                    modal.querySelectorAll('.suggestion-item').forEach(i => i.classList.remove('bg-blue-50', 'border-blue-300'));
                    item.classList.add('bg-blue-50', 'border-blue-300');
                });
            });
            
            document.getElementById('cancelDirectorySelection').addEventListener('click', () => {
                document.body.removeChild(modal);
            });
            
            document.getElementById('validateDirectory').addEventListener('click', async () => {
                const path = document.getElementById('customDirectoryPath').value.trim();
                if (path) {
                    await this.validateAndSetDirectory(path, modal);
                } else {
                    this.showError('Please select or enter a directory path');
                }
            });
            
            // Close modal on background click
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    document.body.removeChild(modal);
                }
            });
            
        } catch (error) {
            console.error('Error showing directory suggestions:', error);
            this.showError('Failed to load directory suggestions');
        }
    }
    
    async validateAndSetDirectory(directoryPath, modal) {
        try {
            const response = await fetch('/api/validate-directory', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ directory: directoryPath })
            });
            
            const data = await response.json();
            
            if (response.ok) {
                // Directory is valid
                document.getElementById('outputDirectory').value = data.path;
                this.outputDirectory = data.path;
                this.showSuccess(`Directory validated: ${data.message}`);
                document.body.removeChild(modal);
            } else {
                this.showError(data.error || 'Directory validation failed');
            }
            
        } catch (error) {
             console.error('Error validating directory:', error);
             this.showError('Failed to validate directory');
         }
     }
     
     updateDirectoryStatus() {
         const input = document.getElementById('outputDirectory');
         const value = input.value.trim();
         
         // Remove existing status indicators
         const existingStatus = document.getElementById('directoryStatus');
         if (existingStatus) {
             existingStatus.remove();
         }
         
         if (value) {
             // Add status indicator
             const statusDiv = document.createElement('div');
             statusDiv.id = 'directoryStatus';
             statusDiv.className = 'mt-2 text-xs';
             statusDiv.innerHTML = `
                 <div class="flex items-center text-yellow-600">
                     <i class="fas fa-clock mr-1"></i>
                     Directory not validated - click Browse or press Tab to validate
                 </div>
             `;
             input.parentElement.appendChild(statusDiv);
         }
     }
     
     async validateDirectoryInput(directoryPath) {
         const statusDiv = document.getElementById('directoryStatus');
         if (!statusDiv) return;
         
         try {
             // Show validating status
             statusDiv.innerHTML = `
                 <div class="flex items-center text-blue-600">
                     <i class="fas fa-spinner fa-spin mr-1"></i>
                     Validating directory...
                 </div>
             `;
             
             const response = await fetch('/api/validate-directory', {
                 method: 'POST',
                 headers: {
                     'Content-Type': 'application/json'
                 },
                 body: JSON.stringify({ directory: directoryPath })
             });
             
             const data = await response.json();
             
             if (response.ok) {
                 // Directory is valid
                 this.outputDirectory = data.path;
                 document.getElementById('outputDirectory').value = data.path;
                 statusDiv.innerHTML = `
                     <div class="flex items-center text-green-600">
                         <i class="fas fa-check-circle mr-1"></i>
                         Directory validated and ready
                     </div>
                 `;
             } else {
                 // Directory is invalid
                 statusDiv.innerHTML = `
                     <div class="flex items-center text-red-600">
                         <i class="fas fa-exclamation-triangle mr-1"></i>
                         ${data.error || 'Invalid directory'}
                     </div>
                 `;
             }
             
         } catch (error) {
             console.error('Error validating directory:', error);
             if (statusDiv) {
                 statusDiv.innerHTML = `
                     <div class="flex items-center text-red-600">
                         <i class="fas fa-exclamation-triangle mr-1"></i>
                         Failed to validate directory
                     </div>
                 `;
             }
         }
     }
    
    handleFileUpload(event) {
        const file = event.target.files[0];
        if (file) {
            this.uploadFile(file);
        }
    }
    
    async uploadFile(file) {
        if (!file.name.endsWith('.ndjson')) {
            this.showError('Please select a valid .ndjson trace file');
            return;
        }
        
        const formData = new FormData();
        formData.append('trace', file);
        
        this.showProgress();
        
        try {
            await this.withRetry(async () => {
                const response = await fetch('/api/upload', {
                    method: 'POST',
                    body: formData
                });
                
                const result = await response.json();
                
                if (!result.success) {
                    throw new Error(result.error || 'File upload failed');
                }
                
                this.jobId = result.jobId;
                this.displayAnalysisResults(result.analysis);
                this.showStep(2);
            }, 3, 2000);
        } catch (error) {
            this.showError('Upload failed: ' + error.message, {
                showRetry: true,
                retryCallback: () => this.uploadFile(file)
            });
        } finally {
            this.hideProgress();
        }
    }
    
    displayAnalysisResults(analysis) {
        // Update individual elements that exist in the HTML
        document.getElementById('totalSteps').textContent = analysis.totalSteps || 0;
        document.getElementById('supportedSteps').textContent = analysis.supportedSteps || 0;
        document.getElementById('conversionRate').textContent = analysis.conversionRate + '%' || '0%';
        
        // Update action breakdown
        const actionBreakdown = document.getElementById('actionBreakdown');
        if (actionBreakdown && analysis.actionTypes) {
            actionBreakdown.innerHTML = '';
            Object.entries(analysis.actionTypes).forEach(([action, count]) => {
                const actionItem = document.createElement('div');
                actionItem.className = 'flex justify-between items-center bg-gray-50 rounded px-4 py-2';
                actionItem.innerHTML = `
                    <span class="font-medium text-gray-700">${action}</span>
                    <span class="bg-blue-100 text-blue-800 px-2 py-1 rounded text-sm">${count}</span>
                `;
                actionBreakdown.appendChild(actionItem);
            });
        }
        
        // Check if configuration is complete now that we have a jobId
        this.checkConfigurationComplete();
    }
    
    async startConversion() {
        console.log('startConversion called with jobId:', this.jobId);
        if (!this.jobId) {
            this.showError('No job ID found. Please upload a file first.');
            return;
        }
        
        console.log('Starting conversion with:', {
            framework: this.selectedFramework,
            language: this.selectedLanguage,
            testFramework: this.selectedTestFramework,
            model: this.selectedModel,
            ollamaUrl: this.ollamaUrl,
            outputDirectory: this.outputDirectory
        });
        
        // Join WebSocket room for this job
        if (this.socket) {
            this.socket.emit('join-job', this.jobId);
        }
        
        // Reset logs for new conversion
        this.conversionLogs = [];
        this.aiInteractions = [];
        this.isStreamingActive = false;
        
        // Show progress
        this.updateProgress(0, 'Initializing AI conversion...');
        
        try {
            await this.withRetry(async () => {
                console.log('Making fetch request to:', `/api/convert/${this.jobId}`);
                const response = await fetch(`/api/convert/${this.jobId}`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        framework: this.selectedFramework,
                        language: this.selectedLanguage,
                        testFramework: this.selectedTestFramework,
                        model: this.selectedModel,
                        ollamaUrl: this.ollamaUrl,
                        outputDirectory: this.outputDirectory
                    })
                });
                
                const result = await response.json();
                
                if (!result.success) {
                    throw new Error(result.error || 'Conversion initialization failed');
                }
                
                this.updateProgress(50, 'Generating test code with AI...');
                
                // Poll for completion
                this.pollConversionStatus();
            }, 2, 3000);
        } catch (error) {
            this.showError('Conversion failed: ' + error.message, {
                showRetry: true,
                retryCallback: () => this.startConversion()
            });
        }
    }
    
    async pollConversionStatus() {
        try {
            const response = await fetch(`/api/status/${this.jobId}`);
            const result = await response.json();
            
            // Update progress with real-time information
            if (result.progress !== undefined && result.message) {
                this.updateProgress(result.progress, result.message);
            }
            
            if (result.status === 'completed') {
                this.updateProgress(100, 'Conversion completed successfully!');
                setTimeout(() => {
                    this.displayConversionResults(result);
                    this.showStep(5); // Move to execution step
                }, 1000);
            } else if (result.status === 'failed') {
                this.showError(result.error || 'Conversion failed');
            } else if (result.status === 'processing' || result.status === 'converting') {
                // Still processing, poll again with shorter interval for better UX
                setTimeout(() => this.pollConversionStatus(), 1500);
            } else {
                // Fallback for other statuses
                setTimeout(() => this.pollConversionStatus(), 2000);
            }
        } catch (error) {
            this.showError('Failed to check conversion status: ' + error.message);
        }
    }
    
    displayConversionResults(result) {
        // Show conversion results section
        const resultsSection = document.getElementById('conversionResults');
        if (resultsSection) {
            resultsSection.classList.remove('hidden');
        }
        
        // Update final statistics in the live stats section
        const finalStats = {
            totalLines: result.stats?.totalLines || this.generatedLinesCount || 0,
            modelUsed: this.selectedModel || '-',
            frameworkUsed: this.selectedFramework || '-',
            pageObjects: result.stats?.pageObjects || 0,
            conversionTime: result.stats?.conversionTime || (Date.now() - this.conversionStartTime),
            fileSize: result.stats?.fileSize || 0
        };
        
        this.updateLiveStatistics(finalStats);
        
        // Show generated code if available
        if (result.generatedCode) {
            const generatedCode = document.getElementById('generatedCode');
            if (generatedCode) {
                generatedCode.textContent = result.generatedCode;
            }
        }
        
        // Update workflow to completion
        this.updateWorkflowStep('completion', 100);
        
        // Update current status to completed
        this.updateCurrentStatus('Conversion completed successfully!', 'completed');
        
        // Stop elapsed time updater
        if (this.elapsedTimeInterval) {
            clearInterval(this.elapsedTimeInterval);
        }
        
        // Show page object analysis if available
        if (result.pageObjectAnalysis) {
            this.displayPageObjectAnalysis(result.pageObjectAnalysis);
        }
        
        // Show action buttons
        const downloadBtn = document.getElementById('downloadTest');
        const executeBtn = document.getElementById('proceedToExecution');
        if (downloadBtn) downloadBtn.classList.remove('hidden');
        if (executeBtn) executeBtn.classList.remove('hidden');
    }
    
    displayPageObjectAnalysis(analysis) {
        const container = document.getElementById('pageObjectResults');
        
        // Handle both old and new analysis formats
        const existingPageObjects = analysis.existingPageObjects || analysis.reusableObjects || [];
        const newPageObjects = analysis.newPageObjects || analysis.newObjects || [];
        const recommendations = analysis.recommendations || [];
        const summary = analysis.summary || {};
        
        container.innerHTML = `
            <h4 class="font-semibold text-gray-800 mb-4">Page Object Analysis Results</h4>
            
            <!-- Summary Section -->
            ${summary.totalElements ? `
                <div class="bg-gray-50 rounded-lg p-4 mb-4">
                    <h5 class="font-medium text-gray-700 mb-2">Analysis Summary</h5>
                    <div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div class="text-center">
                            <div class="text-lg font-bold text-blue-600">${summary.totalElements || 0}</div>
                            <div class="text-gray-600">Total Elements</div>
                        </div>
                        <div class="text-center">
                            <div class="text-lg font-bold text-green-600">${summary.reusableElements || 0}</div>
                            <div class="text-gray-600">Reusable</div>
                        </div>
                        <div class="text-center">
                            <div class="text-lg font-bold text-purple-600">${summary.newPageObjectsNeeded || 0}</div>
                            <div class="text-gray-600">New Objects</div>
                        </div>
                        <div class="text-center">
                            <div class="text-lg font-bold text-orange-600">${recommendations.length || 0}</div>
                            <div class="text-gray-600">Recommendations</div>
                        </div>
                    </div>
                    ${summary.maintenanceImprovement ? `
                        <div class="mt-3 p-3 bg-blue-50 rounded text-sm text-blue-800">
                            <i class="fas fa-lightbulb mr-1"></i>
                            <strong>Maintenance Benefit:</strong> ${summary.maintenanceImprovement}
                        </div>
                    ` : ''}
                </div>
            ` : ''}
            
            <!-- Existing Page Objects -->
            ${existingPageObjects.length > 0 ? `
                <div class="mb-4">
                    <h5 class="font-medium text-gray-700 mb-2">Existing Page Objects</h5>
                    <div class="space-y-2">
                        ${existingPageObjects.map(obj => `
                            <div class="p-3 bg-green-50 rounded-lg border border-green-200">
                                <div class="flex items-center justify-between mb-1">
                                    <span class="font-medium text-green-800">${obj.name || obj}</span>
                                    <span class="text-xs px-2 py-1 bg-green-200 text-green-700 rounded">
                                        ${obj.canReuse ? 'Reusable' : 'Available'}
                                    </span>
                                </div>
                                ${obj.path ? `<div class="text-xs text-green-600 mb-1">${obj.path}</div>` : ''}
                                ${obj.suggestedExtensions?.length ? `
                                    <div class="text-xs text-green-700">
                                        <strong>Extensions:</strong> ${obj.suggestedExtensions.join(', ')}
                                    </div>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
            
            <!-- New Page Objects -->
            ${newPageObjects.length > 0 ? `
                <div class="mb-4">
                    <h5 class="font-medium text-gray-700 mb-2">Recommended New Page Objects</h5>
                    <div class="space-y-2">
                        ${newPageObjects.map(obj => `
                            <div class="p-3 bg-blue-50 rounded-lg border border-blue-200">
                                <div class="flex items-center justify-between mb-1">
                                    <span class="font-medium text-blue-800">${obj.name || obj}</span>
                                    <span class="text-xs px-2 py-1 bg-blue-200 text-blue-700 rounded">
                                        ${obj.priority || 'New'}
                                    </span>
                                </div>
                                ${obj.purpose ? `<div class="text-sm text-blue-700 mb-2">${obj.purpose}</div>` : ''}
                                ${obj.elements?.length ? `
                                    <div class="text-xs text-blue-600 mb-1">
                                        <strong>Elements:</strong> ${obj.elements.slice(0, 3).join(', ')}${obj.elements.length > 3 ? '...' : ''}
                                    </div>
                                ` : ''}
                                ${obj.methods?.length ? `
                                    <div class="text-xs text-blue-600">
                                        <strong>Methods:</strong> ${obj.methods.slice(0, 3).join(', ')}${obj.methods.length > 3 ? '...' : ''}
                                    </div>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
            
            <!-- Recommendations -->
            ${recommendations.length > 0 ? `
                <div class="mb-4">
                    <h5 class="font-medium text-gray-700 mb-2">Recommendations</h5>
                    <div class="space-y-2">
                        ${recommendations.map(rec => `
                            <div class="p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                                <div class="flex items-start justify-between">
                                    <div class="flex-1">
                                        <div class="flex items-center mb-1">
                                            <span class="text-xs px-2 py-1 bg-yellow-200 text-yellow-800 rounded mr-2">
                                                ${rec.type || 'General'}
                                            </span>
                                            ${rec.effort ? `
                                                <span class="text-xs px-2 py-1 ${
                                                    rec.effort === 'low' ? 'bg-green-100 text-green-700' :
                                                    rec.effort === 'medium' ? 'bg-yellow-100 text-yellow-700' :
                                                    'bg-red-100 text-red-700'
                                                } rounded">
                                                    ${rec.effort} effort
                                                </span>
                                            ` : ''}
                                        </div>
                                        <div class="text-sm text-yellow-800 mb-1">${rec.description || rec}</div>
                                        ${rec.benefit ? `
                                            <div class="text-xs text-yellow-700">
                                                <strong>Benefit:</strong> ${rec.benefit}
                                            </div>
                                        ` : ''}
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
            
            ${existingPageObjects.length === 0 && newPageObjects.length === 0 && recommendations.length === 0 ? `
                <div class="text-center py-8 text-gray-500">
                    <i class="fas fa-info-circle text-2xl mb-2"></i>
                    <div>No page object analysis results available</div>
                </div>
            ` : ''}
        `;
        
        document.getElementById('pageObjectAnalysis').classList.remove('hidden');
    }
    
    updateProgress(percentage, text) {
        const progressBar = document.getElementById('progressBar');
        const progressPercent = document.getElementById('progressPercent');
        
        if (progressBar) {
            progressBar.style.width = percentage + '%';
            progressBar.setAttribute('aria-valuenow', percentage);
        }
        
        if (progressPercent) {
            progressPercent.textContent = Math.round(percentage) + '%';
        }
    }
    
    updateLiveStatistics(data) {
        // Update progress percentage
        const progressPercent = document.getElementById('progressPercent');
        if (progressPercent && data.progress !== undefined) {
            progressPercent.textContent = Math.round(data.progress) + '%';
        }
        
        // Update LLM call count
        const llmCallCount = document.getElementById('llmCallCount');
        if (llmCallCount) {
            llmCallCount.textContent = this.llmCallCount;
        }
        
        // Update generated lines
        const generatedLines = document.getElementById('generatedLines');
        if (generatedLines) {
            generatedLines.textContent = this.generatedLinesCount;
        }
    }
    
    startElapsedTimeUpdater() {
        this.elapsedTimeInterval = setInterval(() => {
            if (this.conversionStartTime) {
                const elapsed = Date.now() - this.conversionStartTime;
                const minutes = Math.floor(elapsed / 60000);
                const seconds = Math.floor((elapsed % 60000) / 1000);
                const elapsedTime = document.getElementById('elapsedTime');
                if (elapsedTime) {
                    elapsedTime.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
                }
            }
        }, 1000);
    }
    
    updateWorkflowStep(step, progress) {
        const steps = ['initialization', 'ai_generation', 'page_objects', 'completion'];
        
        steps.forEach((stepName, index) => {
            const stepElement = document.querySelector(`[data-step="${stepName}"]`);
            const indicator = stepElement?.querySelector('.step-indicator');
            
            if (stepElement && indicator) {
                // Remove all status classes
                stepElement.classList.remove('active', 'completed');
                indicator.classList.remove('active', 'completed', 'pending');
                
                if (step === stepName) {
                    // Current active step
                    stepElement.classList.add('active');
                    indicator.classList.add('active');
                    this.currentWorkflowStep = stepName;
                } else if (steps.indexOf(step) > index) {
                    // Completed step
                    stepElement.classList.add('completed');
                    indicator.classList.add('completed');
                } else {
                    // Pending step
                    indicator.classList.add('pending');
                }
            }
        });
    }
    
    updateConnectionStatus(connected, model) {
        const connectionStatus = document.getElementById('connectionStatus');
        const llmConnectionIndicator = document.getElementById('llmConnectionIndicator');
        const connectionStatusText = document.getElementById('connectionStatusText');
        const currentModel = document.getElementById('currentModel');
        
        // Update both connection indicators
        if (llmConnectionIndicator) {
            if (connected) {
                llmConnectionIndicator.className = 'w-2 h-2 bg-green-500 rounded-full';
                if (connectionStatusText) connectionStatusText.textContent = 'Connected';
            } else {
                llmConnectionIndicator.className = 'w-2 h-2 bg-red-500 rounded-full';
                if (connectionStatusText) connectionStatusText.textContent = 'Disconnected';
            }
        }
        
        // Update model display - use selectedModel as fallback
        const modelToDisplay = model || this.selectedModel;
        if (currentModel && modelToDisplay) {
            currentModel.textContent = `Model: ${modelToDisplay}`;
        } else if (currentModel && !modelToDisplay) {
            currentModel.textContent = 'Model: -';
        }
    }
    
    updateCurrentStatus(message, step) {
        const currentStatus = document.getElementById('currentStatus');
        const statusSpinner = document.getElementById('statusSpinner');
        
        if (currentStatus) {
            currentStatus.textContent = message || 'Processing...';
        }
        
        if (statusSpinner) {
            if (step === 'completed') {
                statusSpinner.style.display = 'none';
            } else {
                statusSpinner.style.display = 'block';
            }
        }
    }
    
    addLLMInteraction(interaction) {
        const conversationLog = document.getElementById('llmConversationLog');
        if (!conversationLog) return;
        
        // Remove placeholder if it exists
        const waitingMessage = document.getElementById('waitingMessage');
        if (waitingMessage) {
            waitingMessage.remove();
        }
        
        // Create conversation item container
        const conversationItem = document.createElement('div');
        conversationItem.className = 'conversation-item';
        
        // Generate unique ID for this conversation
        const conversationId = `conversation-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        
        // Calculate token counts (approximate)
        const promptTokens = Math.ceil(interaction.prompt.length / 4);
        const responseTokens = Math.ceil(interaction.response.length / 4);
        const totalTokens = promptTokens + responseTokens;
        
        conversationItem.innerHTML = `
            <div class="conversation-header" onclick="app.toggleConversationExpansion('${conversationId}')">
                <div class="flex items-center justify-between">
                    <div class="flex items-center space-x-3">
                        <i class="fas fa-comments text-blue-500"></i>
                        <div>
                            <div class="font-medium text-gray-800">
                                ${interaction.model || 'AI Assistant'} • ${interaction.step || 'Processing'}
                            </div>
                            <div class="text-sm text-gray-500">
                                ${new Date(interaction.timestamp).toLocaleTimeString()}
                                ${interaction.processingTime ? ` • ${this.formatTime(interaction.processingTime)}` : ''}
                            </div>
                        </div>
                    </div>
                    <div class="flex items-center space-x-2">
                        <span class="token-badge">${totalTokens} tokens</span>
                        <i class="expand-icon fas fa-chevron-down text-gray-400"></i>
                    </div>
                </div>
            </div>
            <div class="conversation-content" id="${conversationId}">
                <div class="conversation-details">
                    <div class="mb-4">
                        <div class="flex items-center space-x-2 mb-2">
                            <i class="fas fa-user text-blue-500"></i>
                            <span class="font-medium text-blue-800">User Prompt</span>
                            <span class="token-badge">${promptTokens} tokens</span>
                        </div>
                        <div class="prompt-text">${this.escapeHtml(interaction.prompt)}</div>
                    </div>
                    <div>
                        <div class="flex items-center space-x-2 mb-2">
                            <i class="fas fa-robot text-green-500"></i>
                            <span class="font-medium text-green-800">${interaction.model || 'AI Assistant'} Response</span>
                            <span class="token-badge">${responseTokens} tokens</span>
                        </div>
                        <div class="response-text">${this.escapeHtml(interaction.response)}</div>
                    </div>
                </div>
            </div>
        `;
        
        conversationLog.appendChild(conversationItem);
        
        // Auto-scroll to bottom
        conversationLog.scrollTop = conversationLog.scrollHeight;
    }
    
    toggleConversationExpansion(conversationId) {
        const content = document.getElementById(conversationId);
        const icon = content.parentElement.querySelector('.expand-icon');
        
        if (content.classList.contains('expanded')) {
            content.classList.remove('expanded');
            icon.classList.remove('fa-chevron-up');
            icon.classList.add('fa-chevron-down');
        } else {
            content.classList.add('expanded');
            icon.classList.remove('fa-chevron-down');
            icon.classList.add('fa-chevron-up');
        }
    }
    
    updateStreamingResponse(text, isComplete, model) {
        const streamingResponse = document.getElementById('streamingResponse');
        const streamingText = document.getElementById('streamingText');
        const streamingModel = document.getElementById('streamingModel');
        
        if (!streamingResponse || !streamingText) return;
        
        if (isComplete) {
            // Hide streaming response with fade out effect
            streamingResponse.style.opacity = '0';
            setTimeout(() => {
                streamingResponse.classList.add('hidden');
                streamingResponse.style.opacity = '1';
                this.streamingBuffer = '';
            }, 300);
        } else {
            // Show streaming response
            streamingResponse.classList.remove('hidden');
            
            // Update model name if provided - use selectedModel as fallback
            const modelToDisplay = model || this.selectedModel || 'AI';
            if (streamingModel) {
                streamingModel.textContent = modelToDisplay;
            }
            
            // Append new text to buffer if provided
            if (text) {
                this.streamingBuffer += text;
            }
            
            // Update the display with typing effect
            if (this.streamingBuffer) {
                this.typeText(streamingText, this.streamingBuffer);
            }
            
            // Auto-scroll to bottom of streaming text
            streamingText.scrollTop = streamingText.scrollHeight;
        }
    }
    
    typeText(element, text) {
        // Clear existing content
        element.innerHTML = '';
        
        // Create a container for the text and cursor
        const textContainer = document.createElement('div');
        textContainer.className = 'inline';
        
        // Add the text content
        textContainer.textContent = this.escapeHtml(text);
        element.appendChild(textContainer);
        
        // Add typing cursor
        const cursor = document.createElement('span');
        cursor.className = 'typing-cursor';
        cursor.textContent = '|';
        element.appendChild(cursor);
        
        // Animate cursor blinking
        cursor.style.animation = 'blink 1s infinite';
    }
    
    startStreamingResponse(model) {
        const streamingResponse = document.getElementById('streamingResponse');
        const streamingModel = document.getElementById('streamingModel');
        
        if (!streamingResponse) return;
        
        // Reset streaming buffer
        this.streamingBuffer = '';
        
        // Show streaming response
        streamingResponse.classList.remove('hidden');
        
        // Set model name - use selectedModel as fallback
        const modelToDisplay = model || this.selectedModel || 'AI';
        if (streamingModel) {
            streamingModel.textContent = modelToDisplay;
        }
        
        // Initialize with empty content and cursor
        const streamingText = document.getElementById('streamingText');
        if (streamingText) {
            streamingText.textContent = ''; // Clear any existing content
            this.typeText(streamingText, 'Initializing AI response...');
        }
    }
    
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    async downloadTest() {
        if (!this.jobId) {
            this.showError('No test available for download');
            return;
        }
        
        try {
            const response = await fetch(`/api/download/${this.jobId}`);
            
            if (response.ok) {
                const blob = await response.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `converted-test-${this.selectedFramework}.zip`;
                document.body.appendChild(a);
                a.click();
                window.URL.revokeObjectURL(url);
                document.body.removeChild(a);
            } else {
                this.showError('Failed to download test');
            }
        } catch (error) {
            this.showError('Download failed: ' + error.message);
        }
    }
    
    async executeTest() {
        if (!this.jobId) {
            this.showError('No test available for execution');
            return;
        }
        
        const headless = document.getElementById('headlessToggle')?.checked || false;
        
        try {
            const response = await fetch(`/api/execute/${this.jobId}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ headless })
            });
            
            const result = await response.json();
            
            if (result.success) {
                this.pollExecutionResults();
            } else {
                this.showError(result.error || 'Execution failed');
            }
        } catch (error) {
            this.showError('Execution failed: ' + error.message);
        }
    }
    
    async pollExecutionResults() {
        try {
            const response = await fetch(`/api/execution-status/${this.jobId}`);
            const result = await response.json();
            
            if (result.status === 'completed' || result.status === 'failed') {
                this.displayExecutionResults(result);
            } else {
                // Still running, poll again
                setTimeout(() => this.pollExecutionResults(), 3000);
            }
        } catch (error) {
            this.showError('Failed to check execution status: ' + error.message);
        }
    }
    
    displayExecutionResults(execution) {
        const container = document.getElementById('executionResults');
        const output = document.getElementById('executionOutput');
        
        output.textContent = execution.output || 'No output available';
        container.classList.remove('hidden');
        
        if (execution.status === 'failed') {
            output.className = 'text-red-400 text-sm font-mono';
        } else {
            output.className = 'text-green-400 text-sm font-mono';
        }
    }
    
    showStep(stepNumber) {
        // Hide all steps
        document.querySelectorAll('.step-content').forEach(step => {
            step.classList.add('hidden');
        });
        
        // Update step indicators
        document.querySelectorAll('.step').forEach((step, index) => {
            const stepNum = index + 1;
            if (stepNum < stepNumber) {
                step.className = 'step completed';
            } else if (stepNum === stepNumber) {
                step.className = 'step active';
            } else {
                step.className = 'step';
            }
        });
        
        // Show current step
        const stepMap = {
            1: 'step-upload',
            2: 'step-analysis',
            3: 'step-config',
            4: 'step-conversion',
            5: 'step-execute'
        };
        
        const stepElement = document.getElementById(stepMap[stepNumber]);
        if (stepElement) {
            stepElement.classList.remove('hidden');
        }
        
        this.currentStep = stepNumber;
    }
    
    showProgress() {
        document.getElementById('loadingSpinner')?.classList.remove('hidden');
    }
    
    hideProgress() {
        document.getElementById('loadingSpinner')?.classList.add('hidden');
    }
    
    showError(message, options = {}) {
        this.showMessage(message, 'error', options);
        
        // Log error for debugging
        console.error('Application Error:', message);
        
        // Update current status to show error
        this.updateCurrentStatus(`Error: ${message}`, 'error');
        
        // Show retry option if applicable
        if (options.retryable && options.retryCallback) {
            this.showRetryOption(message, options.retryCallback, options.maxRetries || 3);
        }
    }
    
    showInfo(message) {
        this.showMessage(message, 'info');
    }
    
    showSuccess(message) {
        this.showMessage(message, 'success');
    }
    
    showRetryOption(errorMessage, retryCallback, maxRetries = 3) {
        // Create retry notification
        const retryToast = document.createElement('div');
        retryToast.className = 'fixed top-20 right-4 bg-yellow-500 text-white px-6 py-4 rounded-lg shadow-lg z-50 max-w-sm';
        retryToast.innerHTML = `
            <div class="flex items-start space-x-3">
                <i class="fas fa-exclamation-triangle mt-1"></i>
                <div class="flex-1">
                    <div class="font-medium mb-2">Operation Failed</div>
                    <div class="text-sm mb-3">${errorMessage}</div>
                    <div class="flex space-x-2">
                        <button class="retry-btn bg-white text-yellow-600 px-3 py-1 rounded text-sm font-medium hover:bg-gray-100">
                            <i class="fas fa-redo mr-1"></i>Retry
                        </button>
                        <button class="dismiss-btn bg-yellow-600 text-white px-3 py-1 rounded text-sm font-medium hover:bg-yellow-700">
                            Dismiss
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        const retryBtn = retryToast.querySelector('.retry-btn');
        const dismissBtn = retryToast.querySelector('.dismiss-btn');
        
        let retryCount = 0;
        
        retryBtn.addEventListener('click', async () => {
            if (retryCount < maxRetries) {
                retryCount++;
                retryBtn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1"></i>Retrying... (${retryCount}/${maxRetries})`;
                retryBtn.disabled = true;
                
                try {
                    await retryCallback();
                    document.body.removeChild(retryToast);
                    this.showSuccess('Operation completed successfully');
                } catch (error) {
                    if (retryCount >= maxRetries) {
                        retryBtn.innerHTML = 'Max retries reached';
                        retryBtn.disabled = true;
                        this.showError('Maximum retry attempts reached. Please try again later.');
                    } else {
                        retryBtn.innerHTML = `<i class="fas fa-redo mr-1"></i>Retry`;
                        retryBtn.disabled = false;
                    }
                }
            }
        });
        
        dismissBtn.addEventListener('click', () => {
            document.body.removeChild(retryToast);
        });
        
        document.body.appendChild(retryToast);
        
        // Auto remove after 30 seconds
        setTimeout(() => {
            if (retryToast.parentNode) {
                retryToast.parentNode.removeChild(retryToast);
            }
        }, 30000);
    }
    
    async withRetry(operation, maxRetries = 3, delay = 1000) {
        let lastError;
        
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                return await operation();
            } catch (error) {
                lastError = error;
                console.warn(`Attempt ${attempt}/${maxRetries} failed:`, error.message);
                
                if (attempt < maxRetries) {
                    // Show retry progress
                    this.updateCurrentStatus(`Retrying... (${attempt}/${maxRetries})`, 'retrying');
                    await this.delay(delay * attempt); // Exponential backoff
                } else {
                    // Final attempt failed
                    this.updateCurrentStatus('All retry attempts failed', 'error');
                }
            }
        }
        
        throw lastError;
    }
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    handleConnectionError(error, retryCallback) {
        const isNetworkError = error.message.includes('fetch') || 
                              error.message.includes('network') || 
                              error.message.includes('connection');
        
        if (isNetworkError) {
            this.showError('Network connection failed. Please check your connection.', {
                retryable: true,
                retryCallback: retryCallback,
                maxRetries: 5
            });
        } else {
            this.showError(error.message, {
                retryable: true,
                retryCallback: retryCallback,
                maxRetries: 3
            });
        }
    }
    
    showMessage(message, type = 'info') {
        // Create toast notification
        const toast = document.createElement('div');
        let bgColor, icon;
        
        switch(type) {
            case 'error':
                bgColor = 'bg-red-500';
                icon = 'fas fa-exclamation-circle';
                break;
            case 'success':
                bgColor = 'bg-green-500';
                icon = 'fas fa-check-circle';
                break;
            default:
                bgColor = 'bg-blue-500';
                icon = 'fas fa-info-circle';
        }
        
        toast.className = `fixed top-4 right-4 ${bgColor} text-white px-6 py-3 rounded-lg shadow-lg z-50 flex items-center space-x-2`;
        toast.innerHTML = `
            <i class="${icon}"></i>
            <span>${message}</span>
        `;
        
        document.body.appendChild(toast);
        
        // Auto remove after 5 seconds
        setTimeout(() => {
            if (toast.parentNode) {
                toast.parentNode.removeChild(toast);
            }
        }, 5000);
    }
    
    formatBytes(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }
    
    formatTime(milliseconds) {
        if (milliseconds < 1000) return milliseconds + 'ms';
        const seconds = Math.floor(milliseconds / 1000);
        if (seconds < 60) return seconds + 's';
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = seconds % 60;
        return minutes + 'm ' + remainingSeconds + 's';
    }
    
    toggleConversionLogs() {
        const logContainer = document.getElementById('logContainer');
        const toggleButton = document.getElementById('toggleLogs');
        const icon = toggleButton.querySelector('i');
        
        if (logContainer.classList.contains('hidden')) {
            logContainer.classList.remove('hidden');
            toggleButton.innerHTML = '<i class="fas fa-eye-slash mr-1"></i>Hide Details';
        } else {
            logContainer.classList.add('hidden');
            toggleButton.innerHTML = '<i class="fas fa-eye mr-1"></i>Show Details';
        }
    }
    
    updateConversionLogsUI() {
        this.updateConversionSteps();
        this.updateAIInteractionsList();
    }
    
    updateConversionSteps() {
        const stepsContainer = document.getElementById('conversionSteps');
        if (!stepsContainer) return;
        
        // Clear existing steps
        stepsContainer.innerHTML = '';
        
        // Add each log entry as a step
        this.conversionLogs.forEach((log, index) => {
            const stepDiv = document.createElement('div');
            stepDiv.className = 'flex items-start space-x-3 p-3 bg-white rounded-lg border border-gray-200';
            
            const iconClass = this.getStepIcon(log.step);
            const timeFormatted = new Date(log.timestamp).toLocaleTimeString();
            
            stepDiv.innerHTML = `
                <div class="flex-shrink-0">
                    <i class="${iconClass} text-lg"></i>
                </div>
                <div class="flex-1 min-w-0">
                    <div class="flex items-center justify-between">
                        <p class="text-sm font-medium text-gray-900">${log.message}</p>
                        <span class="text-xs text-gray-500">${timeFormatted}</span>
                    </div>
                    <p class="text-sm text-gray-600 mt-1">${log.details || ''}</p>
                    ${log.processingTime ? `<span class="text-xs text-blue-600">Processing time: ${this.formatTime(log.processingTime)}</span>` : ''}
                </div>
            `;
            
            stepsContainer.appendChild(stepDiv);
        });
    }
    
    updateAIInteractionsList() {
        const interactionsContainer = document.getElementById('aiInteractionsList');
        if (!interactionsContainer) return;
        
        // Clear existing interactions
        interactionsContainer.innerHTML = '';
        
        // Add each AI interaction
        this.aiInteractions.forEach((interaction, index) => {
            const interactionDiv = document.createElement('div');
            interactionDiv.className = 'bg-white rounded-lg border border-gray-200 p-3';
            
            const timeFormatted = new Date(interaction.timestamp).toLocaleTimeString();
            
            interactionDiv.innerHTML = `
                <div class="flex items-center justify-between mb-2">
                    <span class="text-sm font-medium text-green-600">
                        <i class="fas fa-robot mr-1"></i>
                        ${interaction.model}
                    </span>
                    <span class="text-xs text-gray-500">${timeFormatted}</span>
                </div>
                <div class="text-sm text-gray-700 mb-2">
                    <strong>Prompt:</strong> ${interaction.prompt}
                </div>
                <div class="text-sm text-gray-700 mb-2">
                    <strong>Response:</strong> ${interaction.response}
                </div>
                ${interaction.processingTime ? `<div class="text-xs text-blue-600">Processing time: ${this.formatTime(interaction.processingTime)}</div>` : ''}
            `;
            
            interactionsContainer.appendChild(interactionDiv);
        });
    }
    
    getStepIcon(step) {
        const iconMap = {
            'initializing': 'fas fa-play-circle text-blue-500',
            'trace_analysis': 'fas fa-search text-purple-500',
            'ai_generation': 'fas fa-brain text-green-500',
            'file_setup': 'fas fa-folder text-yellow-500',
            'file_creation': 'fas fa-file-code text-blue-500',
            'environment_setup': 'fas fa-cogs text-orange-500',
            'page_object_analysis': 'fas fa-layer-group text-indigo-500',
            'page_object_completion': 'fas fa-check-circle text-green-500',
            'page_object_error': 'fas fa-exclamation-triangle text-red-500',
            'statistics_calculation': 'fas fa-chart-bar text-purple-500',
            'conversion_completed': 'fas fa-check-circle text-green-500',
            'default': 'fas fa-info-circle text-gray-500'
        };
        
        return iconMap[step] || iconMap['default'];
    }
    
    resetApp() {
        this.currentStep = 1;
        this.jobId = null;
        this.selectedFramework = null;
        this.selectedLanguage = null;
        this.selectedTestFramework = null;
        this.selectedModel = null;
        this.outputDirectory = null;
        this.conversionLogs = [];
        this.aiInteractions = [];
        
        // Reset form inputs
        document.getElementById('fileInput').value = '';
        document.getElementById('ollamaUrl').value = 'http://localhost:11434';
        document.getElementById('outputDirectory').value = '';
        
        // Hide all configuration sections
        document.getElementById('modelSelection').classList.add('hidden');
        document.getElementById('frameworkLanguageSelection').classList.add('hidden');
        document.getElementById('testFrameworkSelection').classList.add('hidden');
        document.getElementById('outputDirectorySelection').classList.add('hidden');
        
        // Reset connection status
        const statusDiv = document.getElementById('connectionStatus');
        statusDiv.innerHTML = '<i class="fas fa-info-circle mr-1"></i>Enter your Ollama server URL and test the connection';
        statusDiv.className = 'text-sm text-gray-600';
        
        this.showStep(1);
    }
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new FrameworkMigrationApp();
});