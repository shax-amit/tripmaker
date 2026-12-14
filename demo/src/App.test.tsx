import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('App (client-side demo)', () => {
  it('shows the intro and examples before planning', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Four agents/)
    expect(screen.getAllByRole('button', { name: /Couple in Barcelona/ })).toHaveLength(1)
  })

  it('animates the agents, then shows the plan; skip jumps to the end', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Couple in Barcelona/ }))
    expect(screen.getByRole('heading', { name: 'Agents at work' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Flights' })).not.toBeInTheDocument()

    act(() => vi.advanceTimersByTime(900))
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the plan' }))

    expect(screen.getByRole('heading', { name: 'Flights' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Day by day' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Budget check' })).toBeInTheDocument()
    expect(screen.getAllByText('Must see').length).toBeGreaterThan(0)
  })

  it('finishes on its own when left running', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Family in Rome/ }))
    for (let i = 0; i < 40; i++) act(() => vi.advanceTimersByTime(500))
    expect(screen.getByRole('heading', { name: /Conflicts the agents resolved/ })).toBeInTheDocument()
    expect(screen.getByText(/Nightlife is not suitable/)).toBeInTheDocument()
  })

  it('shows replanning and an over-budget warning for an impossible budget', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Luxury on a tight budget/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the plan' }))
    expect(screen.getByText(/Replanned \d times/)).toBeInTheDocument()
    const article = screen.getByRole('article')
    expect(within(article).getAllByText(/Budget/).length).toBeGreaterThan(0)
    expect(within(article).getByText('Eiffel Tower summit')).toBeInTheDocument()
  })

  it('validates the form before planning (FR-001)', () => {
    render(<App />)
    fireEvent.change(screen.getByLabelText('Budget (USD, total)'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'Barcelona' } })
    fireEvent.change(screen.getByLabelText('Depart'), { target: { value: '2000-01-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    expect(screen.getByText('Budget must be more than $0.')).toBeInTheDocument()
    expect(screen.getByText(/at least 3 days from today/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Agents at work' })).not.toBeInTheDocument()
  })

  it('ends the plan with a checklist of things to book, which can be ticked off', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /Couple in Barcelona/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the plan' }))
    const list = screen.getByRole('region', { name: 'Book before you go' })
    expect(within(list).getByText('Book your flights')).toBeInTheDocument()
    expect(within(list).getByText('Tickets: Sagrada Família')).toBeInTheDocument()
    const first = within(list).getAllByRole('checkbox')[0]
    fireEvent.click(first)
    expect(first).toBeChecked()
    expect(within(list).getByText(/^1 of \d+ done/)).toBeInTheDocument()
  })

  it('starts with no must-see places', () => {
    render(<App />)
    expect(screen.getByLabelText('Must see (comma separated)')).toHaveValue('')
  })

  it('adds and removes interests of your own', () => {
    render(<App />)
    const input = screen.getByLabelText('Your own interest')
    fireEvent.change(input, { target: { value: 'street art' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Remove street art' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Agents at work' })).not.toBeInTheDocument() // Enter did not submit
    fireEvent.change(input, { target: { value: 'Jazz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove street art' }))
    expect(screen.queryByRole('button', { name: 'Remove street art' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Jazz' })).toBeInTheDocument()
  })

  it('plans around a fixed event and shows it on its day', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '+ Add a fixed event' }))
    const card = screen.getByRole('group', { name: 'Fixed event 1' })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    expect(screen.getByText(/Event 1: give it a name/)).toBeInTheDocument()

    fireEvent.change(within(card).getByLabelText('What'), { target: { value: 'Dana’s wedding' } })
    const departure = (screen.getByLabelText('Depart') as HTMLInputElement).value
    const day3 = new Date(Date.parse(`${departure}T00:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10)
    fireEvent.change(within(card).getByLabelText('Date'), { target: { value: day3 } })
    fireEvent.change(within(card).getByLabelText('Where (optional)'), { target: { value: 'Masia Can Riera' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the plan' }))
    expect(screen.getByText('Dana’s wedding')).toBeInTheDocument()
    expect(screen.getByText('Fixed')).toBeInTheDocument()
    expect(screen.getByText('Masia Can Riera')).toBeInTheDocument()
  })

  it('lets you type any city; signed out, cities without sample data ask you to sign in', () => {
    render(<App />)
    expect(screen.getByLabelText('From')).toHaveAttribute('type', 'text')
    expect(screen.getByLabelText('To')).toHaveAttribute('type', 'text')
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'Tokyo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/Sign in to plan a trip to any city with the AI agents/)
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'פריז' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the plan' }))
    expect(screen.getByRole('heading', { name: 'Flights' })).toBeInTheDocument()
  })

  it('plans from the form after fixing input, honouring chips and must-see text', () => {
    render(<App />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Beach' })[1]) // "Skip" group
    fireEvent.change(screen.getByLabelText('Must see (comma separated)'), { target: { value: 'Casa Batlló, Atlantis' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip to the plan' }))
    expect(screen.getByText(/Not in the plan: Atlantis/)).toBeInTheDocument()
    expect(screen.queryByText('Barceloneta beach')).not.toBeInTheDocument()
  })

  it('switches budget style, pace and interests', () => {
    render(<App />)
    fireEvent.click(screen.getByLabelText('Backpacker'))
    fireEvent.click(screen.getByLabelText('Packed'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Nightlife' })[0])
    fireEvent.change(screen.getByLabelText('Travelers'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Cabin'), { target: { value: 'BUSINESS' } })
    fireEvent.change(screen.getByLabelText('Who’s going'), { target: { value: 'FRIENDS_GROUP' } })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'JFK' } })
    fireEvent.change(screen.getByLabelText('Return'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' }))
    expect(screen.getByText('Enter a return date.')).toBeInTheDocument()
  })
})
