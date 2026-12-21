FROM node:22-alpine

# Install Python + yt-dlp[default] (includes yt-dlp-ejs JS solver) for high-fidelity extraction
RUN apk add --no-cache python3 py3-pip ffmpeg && \
    pip3 install --no-cache-dir --break-system-packages "yt-dlp[default]"

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV PORT=8787
EXPOSE 8787

CMD ["node", "index.js"]
