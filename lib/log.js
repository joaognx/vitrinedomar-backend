// Registro de eventos de segurança (aparecem nos Logs do Render como uma linha JSON).
// Nunca registra senhas, tokens ou códigos.
export function registrar(evento, dados = {}, req) {
    const linha = {
        tipo: 'seguranca',
        evento,
        quando: new Date().toISOString(),
        ...(req ? { ip: req.ip, usuario: req.usuario?.id } : {}),
        ...dados,
    }
    console.log(JSON.stringify(linha))
}
