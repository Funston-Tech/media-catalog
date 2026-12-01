const form = document.querySelector('#upload-form');
const fileInput = document.querySelector('#media-file');
const fileDetails = document.querySelector('#file-details');
const uploadButton = document.querySelector('#upload-button');
const uploadStatus = document.querySelector('#upload-status');
const uploadHelp = document.querySelector('#upload-help');
const catalogStatus = document.querySelector('#catalog-status');
const refreshButton = document.querySelector('#refresh-button');
const grid = document.querySelector('#media-grid');
const emptyState = document.querySelector('#empty-state');
const itemCount = document.querySelector('#item-count');
const cardTemplate = document.querySelector('#media-card-template');

let items = [];
let maxUploadBytes = 25 * 1024 * 1024;
let acceptedTypes = [];

async function request(url, options) {
  const response = await fetch(url, options);
  if (response.status === 204) {
    return null;
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || `Request failed (${response.status}).`);
  }
  return body;
}

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle('error', isError);
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; value >= 1024 && index < units.length; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
  }).format(date);
}

function updateFileDetails() {
  const file = fileInput.files[0];
  fileDetails.textContent = file
    ? `${file.name} · ${formatBytes(file.size)}`
    : 'No file selected';
  uploadButton.disabled = !file;
}

function removeItem(id) {
  items = items.filter((item) => item.id !== id);
  renderItems();
}

function createPreview(item) {
  if (item.kind === 'video') {
    const video = document.createElement('video');
    video.src = item.url;
    video.controls = true;
    video.preload = 'metadata';
    video.playsInline = true;
    video.setAttribute('aria-label', item.name);
    return video;
  }

  const image = document.createElement('img');
  image.src = item.url;
  image.alt = item.name;
  image.loading = 'lazy';
  return image;
}

function createCard(item) {
  const fragment = cardTemplate.content.cloneNode(true);
  fragment.querySelector('.preview').append(createPreview(item));

  const name = fragment.querySelector('.media-name');
  name.textContent = item.name;
  name.title = item.name;

  fragment.querySelector('.media-kind').textContent = item.kind;
  const sizeAndDate = [formatBytes(item.size), formatDate(item.createdAt)]
    .filter(Boolean)
    .join(' · ');
  fragment.querySelector('.media-details').textContent = sizeAndDate;

  const openLink = fragment.querySelector('.open-link');
  openLink.href = item.url;
  openLink.setAttribute('aria-label', `Open ${item.name}`);

  const deleteButton = fragment.querySelector('.delete-button');
  deleteButton.setAttribute('aria-label', `Delete ${item.name}`);
  deleteButton.addEventListener('click', async () => {
    if (!window.confirm(`Delete “${item.name}”? This cannot be undone.`)) {
      return;
    }

    deleteButton.disabled = true;
    deleteButton.textContent = 'Deleting…';
    setStatus(catalogStatus, '');
    try {
      await request(`/api/media/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      removeItem(item.id);
    } catch (error) {
      deleteButton.disabled = false;
      deleteButton.textContent = 'Delete';
      setStatus(catalogStatus, error.message, true);
    }
  });

  return fragment;
}

function renderItems() {
  grid.replaceChildren(...items.map(createCard));
  emptyState.hidden = items.length !== 0;
  itemCount.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
}

async function loadItems() {
  refreshButton.disabled = true;
  try {
    const body = await request('/api/media');
    items = body.items;
    renderItems();
    setStatus(catalogStatus, '');
  } catch (error) {
    setStatus(catalogStatus, error.message, true);
  } finally {
    refreshButton.disabled = false;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = fileInput.files[0];
  if (!file) {
    setStatus(uploadStatus, 'Choose a photo or video first.', true);
    return;
  }
  if (file.size > maxUploadBytes) {
    setStatus(
      uploadStatus,
      `This file is too large. Choose one up to ${formatBytes(maxUploadBytes)}.`,
      true,
    );
    return;
  }
  if (file.type && acceptedTypes.length && !acceptedTypes.includes(file.type)) {
    setStatus(uploadStatus, 'That file type is not supported.', true);
    return;
  }

  uploadButton.disabled = true;
  fileInput.disabled = true;
  setStatus(uploadStatus, `Uploading ${file.name}…`);

  const body = new FormData();
  body.append('media', file, file.name);

  try {
    const item = await request('/api/media', { method: 'POST', body });
    items = [item, ...items];
    renderItems();
    form.reset();
    fileDetails.textContent = 'No file selected';
    setStatus(uploadStatus, `${item.name} was added to your catalog.`);
  } catch (error) {
    setStatus(uploadStatus, error.message, true);
  } finally {
    fileInput.disabled = false;
    uploadButton.disabled = !fileInput.files[0];
  }
});

fileInput.addEventListener('change', updateFileDetails);
refreshButton.addEventListener('click', loadItems);

async function initialize() {
  try {
    const config = await request('/api/config');
    maxUploadBytes = config.maxUploadBytes;
    acceptedTypes = config.acceptedTypes;
    fileInput.accept = acceptedTypes.join(',');
    uploadHelp.textContent = `JPEG, PNG, GIF, WebP, MP4, or WebM. Up to ${formatBytes(maxUploadBytes)} per file.`;
  } catch (error) {
    setStatus(uploadStatus, error.message, true);
  }
  await loadItems();
}

initialize();
