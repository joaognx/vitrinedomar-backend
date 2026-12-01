// Erro com status HTTP e mensagem que pode ser mostrada ao usuário.
export function erroHttp(status, mensagem) {
    const erro = new Error(mensagem)
    erro.status = status
    erro.expose = true
    return erro
}
