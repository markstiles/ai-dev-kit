import fs from "fs"
import path from "path"
import os from "os"

export interface SplitWorkflowState {
  componentName: string
  jiraTicket: string
  figmaUrl: string
  variants: string[]
  framework: string
  isVariant: boolean
  currentStep: number
  totalSteps: number
  lastUpdated: string
}

export interface SplitWorkflowManager {
  saveState: (state: Omit<SplitWorkflowState, 'currentStep' | 'totalSteps' | 'lastUpdated'>) => void
  loadState: (componentName: string, jiraTicket: string) => SplitWorkflowState | null
  getNextStep: (componentName: string, jiraTicket: string) => number
  resetState: (componentName: string, jiraTicket: string) => void
  clearAllStates: () => void
}

const TEMP_DIR = path.join(os.tmpdir(), 'vxa-cli')
const STATE_FILE_PREFIX = 'split-workflow'

function getStateFilePath(componentName: string, jiraTicket: string): string {
  const filename = `${STATE_FILE_PREFIX}-${componentName}-${jiraTicket}.json`
  return path.join(TEMP_DIR, filename)
}

function ensureTempDir(): void {
  if (!fs.existsSync(TEMP_DIR)) {
    fs.mkdirSync(TEMP_DIR, { recursive: true })
  }
}

function createStateKey(componentName: string, jiraTicket: string): string {
  return `${componentName}-${jiraTicket}`.toLowerCase().replace(/[^a-z0-9-]/g, '-')
}

export const splitWorkflowManager: SplitWorkflowManager = {
  saveState: (state) => {
    ensureTempDir()
    const filePath = getStateFilePath(state.componentName, state.jiraTicket)
    
    let currentStep = 1
    let existingState: SplitWorkflowState | null = null
    
    // Try to load existing state to get current step
    if (fs.existsSync(filePath)) {
      try {
        const fileContent = fs.readFileSync(filePath, 'utf8')
        existingState = JSON.parse(fileContent) as SplitWorkflowState
        currentStep = existingState.currentStep || 1
      } catch (error) {
        // If we can't read existing state, start from step 1
        currentStep = 1
      }
    }
    
    const fullState: SplitWorkflowState = {
      ...state,
      currentStep,
      totalSteps: 4,
      lastUpdated: new Date().toISOString()
    }
    
    fs.writeFileSync(filePath, JSON.stringify(fullState, null, 2))
  },

  loadState: (componentName, jiraTicket) => {
    const filePath = getStateFilePath(componentName, jiraTicket)
    
    if (!fs.existsSync(filePath)) {
      return null
    }
    
    try {
      const fileContent = fs.readFileSync(filePath, 'utf8')
      return JSON.parse(fileContent) as SplitWorkflowState
    } catch (error) {
      // If file is corrupted, remove it and return null
      fs.unlinkSync(filePath)
      return null
    }
  },

  getNextStep: (componentName, jiraTicket) => {
    const state = splitWorkflowManager.loadState(componentName, jiraTicket)
    if (!state) {
      return 1 // Start with step 1 if no state exists
    }
    
    // If current step is the last step, stay on last step
    if (state.currentStep >= state.totalSteps) {
      return state.totalSteps
    }
    
    // Otherwise return next step
    return state.currentStep + 1
  },

  resetState: (componentName, jiraTicket) => {
    const filePath = getStateFilePath(componentName, jiraTicket)
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  },

  clearAllStates: () => {
    if (!fs.existsSync(TEMP_DIR)) {
      return
    }
    
    const files = fs.readdirSync(TEMP_DIR)
    files
      .filter(file => file.startsWith(STATE_FILE_PREFIX))
      .forEach(file => {
        fs.unlinkSync(path.join(TEMP_DIR, file))
      })
  }
}

export function advanceWorkflowStep(componentName: string, jiraTicket: string): void {
  const state = splitWorkflowManager.loadState(componentName, jiraTicket)
  if (!state) {
    throw new Error('No workflow state found. Please run the command with --split first.')
  }
  
  if (state.currentStep < state.totalSteps) {
    const updatedState: SplitWorkflowState = {
      ...state,
      currentStep: state.currentStep + 1,
      lastUpdated: new Date().toISOString()
    }
    
    const filePath = getStateFilePath(componentName, jiraTicket)
    fs.writeFileSync(filePath, JSON.stringify(updatedState, null, 2))
  }
}

export function setWorkflowStep(componentName: string, jiraTicket: string, step: number): void {
  const state = splitWorkflowManager.loadState(componentName, jiraTicket)
  if (!state) {
    throw new Error('No workflow state found. Please run the command with --split first.')
  }
  
  if (step < 1 || step > state.totalSteps) {
    throw new Error(`Step must be between 1 and ${state.totalSteps}`)
  }
  
  const updatedState: SplitWorkflowState = {
    ...state,
    currentStep: step,
    lastUpdated: new Date().toISOString()
  }
  
  const filePath = getStateFilePath(componentName, jiraTicket)
  fs.writeFileSync(filePath, JSON.stringify(updatedState, null, 2))
}