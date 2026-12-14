import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AgentInputError, researchTrip } from '../server/agents'
import { fakeLlm } from '../server/testing'
import { installFakeApi } from './test/fake-api'
import { identityMock } from './test/identity-mock'

const ALICE = { id: 'alice', email: 'alice@example.com', confirmedAt: '2026-01-01' }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function renderSignedIn() {
  identityMock.setUser(ALICE)
  render(<App />)
  await screen.findByText('alice@example.com')
}

describe('App with the backend (signed in)', () => {
  it('plans on the server, saves the trip and lists it under My trips', async () => {
    const api = installFakeApi({ user: () => ALICE })
    await renderSignedIn()
    expect(await screen.findByText(/No saved trips yet/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Couple in Barcelona/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Skip to the plan' }))

    expect(await screen.findByRole('heading', { name: 'Budget check' })).toBeInTheDocument()
    expect(api.calls).toContain('POST /api/trips')
    expect(api.repo.rows.size).toBe(1)
    const list = screen.getByRole('region', { name: 'My trips' })
    await waitFor(() => expect(within(list).getByText(/Tel Aviv to Barcelona/)).toBeInTheDocument())
    expect(within(list).getByText(/Ready/)).toBeInTheDocument()
    expect(screen.getByText('Add a cover photo')).toBeInTheDocument()
  })

  it('waits for the background planner by polling', async () => {
    const api = installFakeApi({ user: () => ALICE, planImmediately: false })
    await renderSignedIn()
    fireEvent.click(screen.getByRole('button', { name: /Family in Rome/ }))
    expect(await screen.findByText(/AI agents are researching and planning it on the server/)).toBeInTheDocument()
    await waitFor(() => expect(api.repo.rows.size).toBe(1))
    await act(async () => {
      await api.runPlan([...api.repo.rows.keys()][0])
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Skip to the plan' }, { timeout: 3000 }))
    expect(await screen.findByText(/Nightlife is not suitable/)).toBeInTheDocument()
  })

  it('opens a saved trip without replaying the animation, and deletes it', async () => {
    const api = installFakeApi({ user: () => ALICE })
    await renderSignedIn()
    fireEvent.click(screen.getByRole('button', { name: /Couple in Barcelona/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Skip to the plan' }))
    const list = screen.getByRole('region', { name: 'My trips' })
    const open = await within(list).findByRole('button', { name: /^Tel Aviv to Barcelona/ })
    fireEvent.click(open)
    expect(await screen.findByRole('heading', { name: 'Flights' })).toBeInTheDocument()

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(within(list).getByRole('button', { name: /Delete Tel Aviv to Barcelona/ }))
    await waitFor(() => expect(api.repo.rows.size).toBe(0))
    expect(await within(list).findByText(/No saved trips yet/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Flights' })).not.toBeInTheDocument()
  })

  it('uploads and removes a cover photo through the API', async () => {
    const api = installFakeApi({ user: () => ALICE })
    await renderSignedIn()
    fireEvent.click(screen.getByRole('button', { name: /Couple in Barcelona/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Skip to the plan' }))

    const input = screen.getByLabelText('Add a cover photo') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['abc'], 'cover.pdf', { type: 'application/pdf' })] } })
    expect(await screen.findByText('Choose a JPEG, PNG or WebP image.')).toBeInTheDocument()

    fireEvent.change(input, { target: { files: [new File(['abc'], 'cover.png', { type: 'image/png' })] } })
    expect(await screen.findByRole('img', { name: /Cover photo/ })).toBeInTheDocument()
    expect(api.photos.items.size).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    await waitFor(() => expect(api.photos.items.size).toBe(0))
    expect(screen.queryByRole('img', { name: /Cover photo/ })).not.toBeInTheDocument()
  })

  it('plans a city typed by hand with the AI agents', async () => {
    const llm = fakeLlm()
    const api = installFakeApi({ user: () => ALICE, research: (p) => researchTrip(p, llm, 'test-model') })
    await renderSignedIn()
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'תל אביב' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'Tokyo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Skip to the plan' }))
    expect(await screen.findByText(/Researched by the AI agents/)).toBeInTheDocument()
    expect(screen.getAllByText(/Tokyo/).length).toBeGreaterThan(0)
    expect(llm.calls.map((c) => c.tool).sort()).toEqual(['submit_attractions', 'submit_flights_and_hotels'])
    expect(api.repo.rows.size).toBe(1)
    expect([...api.repo.rows.values()][0].plan?.dataSource).toBe('ai')
  })

  it('shows a failed plan with the agents’ reason', async () => {
    installFakeApi({
      user: () => ALICE,
      research: async () => {
        throw new AgentInputError('“Atlantis” is not a real city.')
      },
    })
    await renderSignedIn()
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'Atlantis' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    expect(await screen.findByText(/could not plan this trip: “Atlantis” is not a real city/)).toBeInTheDocument()
  })

  it('asks to sign in again when the session has ended', async () => {
    let user: typeof ALICE | null = ALICE
    installFakeApi({ user: () => user })
    await renderSignedIn()
    user = null
    fireEvent.click(screen.getByRole('button', { name: /Couple in Barcelona/ }))
    expect((await screen.findAllByText(/Sign in again to save trips/)).length).toBeGreaterThan(0)
  })
})

describe('Accounts (Netlify Identity)', () => {
  it('signs in, shows the account, and signs out', async () => {
    installFakeApi({ user: () => ALICE })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alice@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } })
    fireEvent.click(within(screen.getByRole('form', { name: 'Sign in' })).getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Email or password is incorrect.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-horse' } })
    fireEvent.click(within(screen.getByRole('form', { name: 'Sign in' })).getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('alice@example.com')).toBeInTheDocument()
    expect(screen.getByText(/Signed in as/)).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'My trips' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Create account' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'My trips' })).not.toBeInTheDocument()
  })

  it('signs in right after creating an account, so the API accepts the session', async () => {
    installFakeApi({ user: () => (identityMock.hasSession() ? { id: 'u-2' } : null) })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'fresh@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('fresh@example.com')).toBeInTheDocument()
    expect(identityMock.hasSession()).toBe(true)
    expect(await screen.findByText(/No saved trips yet/)).toBeInTheDocument()
  })

  it('creates an account that is ready at once', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }))
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument()
    expect(screen.getByText('At least 8 characters.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(/Your account is ready and you are signed in/)).toBeInTheDocument()
    expect(screen.getByText('new@example.com')).toBeInTheDocument()
  })

  it('creates an account that needs email confirmation', async () => {
    identityMock.setAutoconfirm(false)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(/Open the link we sent to new@example.com/)).toBeInTheDocument()
  })

  it('reports an existing account, switches modes, and cancel closes the form', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create one' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'taken@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(/already exists/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in instead' }))
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument()
  })

  it('confirms an email from the link in the URL', async () => {
    identityMock.setCallback({ type: 'confirmation', user: ALICE })
    render(<App />)
    expect(await screen.findByText(/Your email is confirmed/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/Your email is confirmed/)).not.toBeInTheDocument()
  })

  it('explains an expired link', async () => {
    identityMock.setCallback(new Error('expired'))
    render(<App />)
    expect(await screen.findByText(/expired or was already used/)).toBeInTheDocument()
  })
})
