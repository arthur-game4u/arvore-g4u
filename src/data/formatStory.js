export function deliveryStory(store) {
  if (store.story) return store.story
  return `Loja ${store.name} dia ${store.date} ${store.reason} pela gestora ${store.manager} para o colaborador ${store.collaborator}.`
}