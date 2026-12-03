import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Mismo sobre que la API: axios.data = { status, message, data: { data } } en las dos estadísticas.
vi.mock('../services/api', () => ({
  getAdminStats: vi.fn().mockResolvedValue({ data: { data: { usuarios: {}, reportes: {} } } }),
  getStatsCategoria: vi.fn().mockResolvedValue({ data: { data: { total: 1, data: [{ codigo: 'agua', nombre: 'Contaminacion de Agua', total_reportes: 2 }] } } }),
  getStatsIA: vi.fn().mockResolvedValue({ data: { data: { data: { total_procesados: 4, confianza: { promedio: 80, distribucion: { alta: 3, media: 1, baja: 0 } } } } } }),
}));
vi.mock('../utils/animations.jsx', () => ({ CountUp: ({ target }) => <span>{target}</span> }));

import AdminPanel from './AdminPanel';

describe('AdminPanel', () => {
  it('muestra categorías y estadísticas de IA con el formato real de la API', async () => {
    render(<MemoryRouter><AdminPanel /></MemoryRouter>);
    expect(await screen.findByText('Contaminacion de Agua')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
  });
});
