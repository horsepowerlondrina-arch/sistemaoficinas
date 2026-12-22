import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { publicDocument } from '../server/services/documents';
import { OrderPrint } from '../src/components/OrderPrint';

const vehicle = { id: 'v', plate: 'ABC1D23', brand: 'Fiat', model: 'Uno', fipe_model: 'Uno 1.0 Fire Flex 8V 4p', year: 2020, model_year: 2021, color: 'Prata', fuel: 'Flex', chassis: '9BD00000000000001', km: 99000, tenant_id: 'private-tenant', customer_id: 'private-customer' };
const order = { id: 'o', number: 1, status: 'completed', entered_on: '2026-12-03', km: 45200, items: [], notes: 'PRIVATE NOTES' };
const snapshot = { shop: { id: 'a', name: 'Oficina fictícia' }, vehicle, order, customer: { name: 'Cliente fictício', phone: 'PRIVATE PHONE' }, revision: 1 };

test('PDF and public document show identical complete vehicle data from the snapshot', () => {
  const publicData = publicDocument(snapshot);
  const pdf = renderToStaticMarkup(React.createElement(OrderPrint, { tenant: snapshot.shop, order, vehicle }));
  const link = renderToStaticMarkup(React.createElement(OrderPrint, { publicView: true, tenant: snapshot.shop, order: { ...publicData, id: 'public' }, vehicle: { id: 'public', ...publicData.vehicle_details } }));
  const vehicleBlock = (html: string) => html.slice(html.indexOf('<b>Veículo:</b>'), html.indexOf('<section class="hp-print-section">'));
  assert.equal(vehicleBlock(pdf), vehicleBlock(link));
  for (const value of ['45.200 km', vehicle.fipe_model, '2020 / 2021', 'Prata', 'Flex', vehicle.chassis]) assert.ok(link.includes(value), value);
  for (const value of ['99.000', 'private-tenant', 'private-customer', 'PRIVATE PHONE', 'PRIVATE NOTES']) assert.ok(!JSON.stringify(publicData).includes(value), value);
  assert.equal(publicData.km, 45200);
});

test('missing mileage never becomes zero or the vehicle current mileage', () => {
  for (const km of [undefined, null, '', -1, 'invalid']) {
    const html = renderToStaticMarkup(React.createElement(OrderPrint, { publicView: true, tenant: snapshot.shop, order: { ...order, km }, vehicle }));
    assert.ok(html.includes('<b>KM:</b> Não informado'));
    assert.ok(!html.includes('99.000'));
  }
  const html = renderToStaticMarkup(React.createElement(OrderPrint, { tenant: snapshot.shop, order: { ...order, km: 0 }, vehicle }));
  assert.ok(html.includes('<b>KM:</b> 0 km'));
});

test('older snapshots and guest vehicles remain readable without inventing missing fields', () => {
  const publicData = publicDocument({ ...snapshot, vehicle: null, order: { ...order, km: undefined, guest_vehicle: 'Veículo avulso', guest_plate: 'ABC1D23' } });
  assert.equal(publicData.vehicle_details, null);
  const html = renderToStaticMarkup(React.createElement(OrderPrint, { publicView: true, tenant: snapshot.shop, order: { ...publicData, id: 'public', guest_vehicle: publicData.vehicle, guest_plate: publicData.plate } }));
  assert.ok(html.includes('Veículo avulso'));
  assert.ok(html.includes('<b>KM:</b> Não informado'));
});

test("itens não aprovados aparecem somente nas observações do PDF e do link", () => {
  const rejected = { id: "rejected", kind: "service", name: "Reparo recusado", quantity: 2, price: 10000, not_approved: 1 };
  const data = { ...order, total: 5000, discount: 0, items: [rejected, { id: "approved", kind: "product", name: "Peça aprovada", quantity: 1, price: 5000 }] };
  const publicData = publicDocument({ ...snapshot, order: data });
  assert.deepEqual(publicData.items[0], { kind: "service", name: "Reparo recusado", quantity: 2, not_approved: 1 });
  assert.equal(publicData.items[1].price, 5000);
  assert.equal(data.items[0].price, 10000);
  for (const props of [{ order: data }, { publicView: true, order: { ...publicData, id: "public" } }]) {
    const html = renderToStaticMarkup(React.createElement(OrderPrint, { ...props, tenant: snapshot.shop }));
    assert.equal(html.match(/Reparo recusado/g)?.length, 1);
    assert.match(html, /Itens não aprovados pelo cliente/);
    assert.doesNotMatch(html, /Total não aprovado|200,00|100,00/);
    assert.match(html, /50,00/);
    assert.doesNotMatch(html.slice(0, html.indexOf("hp-print-notes")), /Reparo recusado/);
  }
});
