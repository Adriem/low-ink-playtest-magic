import { render, screen } from '@testing-library/react';
import App from './App';

vi.mock('jspdf', () => ({ jsPDF: vi.fn() }));
vi.mock('./adapters/scryfall', () => ({
  fetchCard: vi.fn(),
  getSymbolImage: vi.fn(() => Promise.resolve(undefined)),
  onSymbolLoadError: vi.fn(),
}));

test('renders the footer, with where to report issues', () => {
  render(<App />);
  expect(screen.getByRole('link', { name: 'Report here' })).toBeInTheDocument();
});

test('renders the card search form, in the main part of the page', () => {
  render(<App />);
  expect(screen.getByRole('main')).toContainElement(screen.getByRole('textbox', { name: 'Card name' }));
  expect(screen.getByPlaceholderText(/colossal dreadmaw/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
});
