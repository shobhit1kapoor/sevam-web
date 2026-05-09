import { SERVICE_CATALOG_SEED } from "@/lib/server/service-catalog-seed";

export type ServiceCatalogResponse = {
  categories: Array<{
    id: string;
    slug: string;
    name: string;
    iconKey: string;
    color: string;
    bg: string;
    sortOrder: number;
    services: Array<{
      id: string;
      slug: string;
      name: string;
      description: string;
      price: number;
      originalPrice: number | null;
      duration: string;
      rating: number;
      reviews: number;
      image: string;
      process: string[];
      deliveryTime: string | null;
      jobType: string | null;
      sortOrder: number;
    }>;
  }>;
};

export async function getServiceCatalog(): Promise<ServiceCatalogResponse> {
  return {
    categories: SERVICE_CATALOG_SEED.map((category) => ({
      id: `category-${category.slug}`,
      slug: category.slug,
      name: category.name,
      iconKey: category.iconKey,
      color: category.color,
      bg: category.bg,
      sortOrder: category.sortOrder,
      services: category.services.map((service, index) => ({
        id: `service-${category.slug}-${service.slug}`,
        slug: service.slug,
        name: service.name,
        description: service.description,
        price: service.price,
        originalPrice: null,
        duration: service.duration,
        rating: service.rating,
        reviews: service.reviews,
        image: service.image,
        process: service.process,
        deliveryTime: service.deliveryTime,
        jobType: service.jobType,
        sortOrder: index + 1,
      })),
    })),
  };
}
