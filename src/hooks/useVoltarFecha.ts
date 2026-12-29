import { useEffect, useRef } from 'react';

/**
 * O botão voltar do celular fecha o painel aberto, em vez de sair do app.
 *
 * Um painel não é uma tela e não tem endereço próprio (`useTelaNoEndereco`) — então, sem isto, abrir
 * um formulário em tela cheia e apertar voltar no Android descarta tudo e troca de tela. É o gesto
 * mais natural do mundo para "fechar isso aqui", e era o mais destrutivo.
 *
 * Como funciona: ao abrir, o painel empilha uma entrada no histórico que não leva a lugar nenhum.
 * O voltar consome essa entrada, o `popstate` chega aqui e o painel fecha. Quando o painel é
 * fechado por outro caminho (o X, o Esc, salvar), a limpeza desempilha a entrada que colocamos —
 * senão o próximo "voltar" gastaria um toque sem fechar nada, e a pessoa apertaria de novo,
 * saindo do app.
 *
 * Empilhar um por painel também resolve o painel dentro do painel: cada um consome o seu. O
 * `popstate` chega a todos os painéis abertos, então cada um confere se foi a **sua** entrada que
 * saiu — se a do topo ainda é a dele, quem fechou foi o painel de cima.
 */
/**
 * A entrada do histórico que um painel acabou de largar e que ainda não foi desempilhada.
 *
 * O `history.back()` da limpeza é **assíncrono**: o `popstate` que ele provoca chega depois, e
 * chega para quem estiver escutando naquele momento. Se outro painel abriu nesse intervalo, ele
 * recebe o evento como se a pessoa tivesse apertado voltar e fecha na mesma hora — o painel "não
 * abre". Era o que acontecia com a ficha de avaliação, montada já aberta: o StrictMode monta,
 * desmonta e remonta o efeito, e a remontagem levava o `popstate` da desmontagem.
 *
 * Por isso a limpeza não desempilha na hora. Ela agenda, e quem abrir antes de o agendamento
 * rodar **adota** a entrada largada em vez de empilhar outra: o histórico fica com a mesma
 * profundidade e nenhum `popstate` fantasma é disparado.
 */
let largada: { marca: string; timer: ReturnType<typeof setTimeout> } | null = null;

/** O fechamento de um painel está desempilhando a entrada dele, e o `popstate` ainda não chegou. */
let desempilhando = false;
const esperando: (() => void)[] = [];

/** O `popstate` que está chegando veio do fechamento de um painel, e não de alguém apertando voltar. */
export const voltandoSozinho = (): boolean => desempilhando;

/**
 * Roda `acao` com o histórico parado — agora, ou assim que o desempilhar em andamento terminar.
 * Empilhar no meio dele poria a entrada nova no lugar errado, e o voltar a desfaria.
 */
export function quandoOHistoricoParar(acao: () => void): void {
  if (desempilhando) esperando.push(acao);
  else acao();
}

function desempilhar(): void {
  desempilhando = true;
  const terminar = () => {
    window.removeEventListener('popstate', terminar);
    clearTimeout(prazo);
    desempilhando = false;
    esperando.splice(0).forEach((acao) => acao());
  };
  // O `popstate` sempre vem; o prazo é só para nada ficar esperando para sempre se ele não vier.
  const prazo = setTimeout(terminar, 1000);
  window.addEventListener('popstate', terminar);
  window.history.back();
}

/**
 * O navegador, ao voltar no histórico, devolve a rolagem que a página tinha naquela entrada. A
 * página não muda de lugar ao fechar um painel, e uma tela abre no topo — mas quando o painel
 * leva a outra tela (o "Agendar" do painel da linha do tempo abre a Agenda), o `history.back()`
 * do fechamento devolvia a rolagem da tela Hoje à Agenda, que abria lá no rodapé.
 */
if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

export function useVoltarFecha(aberto: boolean, fechar: () => void): void {
  // Sempre a função do último render: a da abertura não sabe que algo foi digitado depois, e o
  // voltar fechava o formulário sem perguntar se podia descartar.
  const fecharRef = useRef(fechar);
  fecharRef.current = fechar;

  useEffect(() => {
    if (!aberto || typeof window === 'undefined') return;

    // Marca única: é por ela que a limpeza confere se a entrada do topo ainda é a nossa antes
    // de desempilhar.
    let marca: string;
    if (largada && window.history.state?.laviePainel === largada.marca) {
      clearTimeout(largada.timer);
      marca = largada.marca;
      largada = null;
    } else {
      marca = `painel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      window.history.pushState({ laviePainel: marca }, '');
    }

    let fechadoPeloVoltar = false;
    let encerrado = false;
    const aoVoltar = () => {
      // Quem saiu do histórico foi um painel aberto por cima deste — o calendário do formulário,
      // fechado ao escolher o dia —, e a nossa entrada voltou a ser o topo. O voltar não era
      // conosco: sem isto, escolher a data fechava o formulário inteiro.
      if (window.history.state?.laviePainel === marca) return;
      fechadoPeloVoltar = true;
      fecharRef.current();
      // O painel pode não fechar: com algo digitado, ele pergunta se descarta. A entrada dele já foi
      // gasta; sem repor, o voltar seguinte trocaria de tela por baixo da pergunta e o que foi
      // digitado se perderia.
      setTimeout(() => {
        if (encerrado) return;
        fechadoPeloVoltar = false;
        window.history.pushState({ laviePainel: marca }, '');
      }, 0);
    };
    window.addEventListener('popstate', aoVoltar);

    return () => {
      encerrado = true;
      window.removeEventListener('popstate', aoVoltar);
      if (fechadoPeloVoltar) return;
      if (window.history.state?.laviePainel !== marca) return;
      const timer = setTimeout(() => {
        if (largada?.marca !== marca) return;
        largada = null;
        if (window.history.state?.laviePainel === marca) desempilhar();
      }, 0);
      largada = { marca, timer };
    };
  }, [aberto]);
}

/** Quantos painéis estão travando a rolagem agora, e o `overflow` do body antes do primeiro. */
let travas = 0;
let overflowAntesDaTrava = '';

/**
 * Trava a rolagem da página enquanto um painel está aberto.
 *
 * Sem isto, rolar dentro do painel "vaza" para a página atrás dele assim que a lista do painel
 * chega ao fim — e, no iOS, a página atrás fica deslocada quando o painel fecha.
 *
 * É uma contagem, e não "guardar o valor de antes e devolver": com dois painéis abertos ao mesmo
 * tempo (um formulário e a confirmação dele, por exemplo), o segundo guardaria "travado" como o
 * valor de antes; se o primeiro fechasse antes dele, a página continuava travada depois que os
 * dois fechavam — e a rolagem só voltava recarregando o app.
 */
export function useTravarRolagem(aberto: boolean): void {
  useEffect(() => {
    if (!aberto || typeof document === 'undefined') return;
    if (travas === 0) {
      overflowAntesDaTrava = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    travas += 1;
    return () => {
      travas = Math.max(0, travas - 1);
      if (travas === 0) document.body.style.overflow = overflowAntesDaTrava;
    };
  }, [aberto]);
}
