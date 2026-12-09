// Catalogo comercial compartilhado pelos dois motores (SQLite e PostgreSQL).
// Pacotes fora de venda por decisao comercial continuam visiveis na vitrine com
// a tarja "Em breve", mas a compra e recusada em qualquer caminho do servidor.
export const COMING_SOON_PRODUCTS = new Set(['f1w-academy']);
export const isComingSoon = id => COMING_SOON_PRODUCTS.has(String(id ?? ''));
