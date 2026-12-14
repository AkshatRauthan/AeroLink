FROM golang:1.24-alpine AS builder
WORKDIR /src

COPY data-gen/go.mod data-gen/go.sum ./
RUN go mod download

COPY data-gen/. .
RUN CGO_ENABLED=0 GOOS=linux go build -o /out/datagen ./cmd/datagen

FROM alpine:3.20
WORKDIR /app
RUN apk add --no-cache ca-certificates tzdata
COPY --from=builder /out/datagen /usr/local/bin/datagen
COPY data-gen/seed ./seed

ENV HOST=0.0.0.0
ENV PORT=7900
ENV SEED_DIR=/app/seed
EXPOSE 7900
CMD ["/usr/local/bin/datagen"]
